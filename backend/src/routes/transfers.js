const express = require('express');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { run, get, query, withTransaction } = require('../db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();
const ML_ENGINE_URL = process.env.ML_ENGINE_URL || 'http://localhost:8000';
const accountHash = (value) => crypto.createHash('sha256').update(String(value).replace(/\s+/g, '')).digest('hex');
const asTimestamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

const getModelRisk = async (transaction) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(`${ML_ENGINE_URL}/predict`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([transaction]), signal: controller.signal });
    if (!response.ok) throw new Error(`ML engine returned ${response.status}`);
    const result = await response.json();
    return result[0] || null;
  } catch (error) {
    if (process.env.REQUIRE_ML_ENGINE === 'true') throw Object.assign(new Error('ML risk engine is unavailable. Transfers are temporarily paused.'), { status: 503 });
    return null;
  } finally { clearTimeout(timeout); }
};

const riskForTransfer = async ({ sender, receiver, amount, receiverNumber }) => {
  const average = await get(`SELECT AVG(amount) AS average FROM transactions WHERE account_id = ? AND type = 'debit' AND date >= datetime('now', '-90 days')`, [sender.id]);
  const familiar = await get(`SELECT COUNT(*) AS count FROM transfers WHERE user_id = ? AND to_account_number = ? AND status = 'Success'`, [sender.user_id, receiverNumber]);
  const recent = await get(`SELECT COUNT(*) AS count FROM transfers WHERE user_id = ? AND created_at >= datetime('now', '-1 hour')`, [sender.user_id]);
  const hour = new Date().getHours();
  const avg = Number(average?.average) || Math.max(sender.balance * 0.08, 1);
  const reasons = [];
  let score = 8;
  if (amount > avg * 3) { score += 40; reasons.push(`Amount is ${(amount / avg).toFixed(1)}× above the sender's recent average.`); }
  else reasons.push('Amount is within the sender’s recent transfer pattern.');
  if (!familiar?.count) { score += 22; reasons.push('Recipient has no prior successful transfer history.'); }
  else reasons.push('Recipient has prior successful transfer history.');
  if (recent?.count >= 3) { score += 18; reasons.push(`${recent.count} transfers were initiated in the last hour.`); }
  if (hour < 6 || hour >= 23) { score += 12; reasons.push('Transfer is being initiated at an irregular local hour.'); }
  if (receiver.user_id === sender.user_id) { score = Math.max(score - 8, 0); reasons.push('Recipient is another account belonging to the sender.'); }
  score = Math.min(Math.round(score), 100);
  const modelRisk = await getModelRisk({ date: asTimestamp(), description: `Transfer to ${receiver.user_name}`, amount, type: 'debit', balance: sender.balance - amount, category: 'Transfer' });
  if (modelRisk) {
    score = Math.round((score * 0.55) + (Number(modelRisk.risk_score || 0) * 0.45));
    if (Array.isArray(modelRisk.reasons)) reasons.push(...modelRisk.reasons.map((reason) => `ML: ${reason}`));
  } else {
    reasons.push('Behavioral risk engine used; the optional ML service was unavailable.');
  }
  score = Math.min(score, 100);
  return { risk_score: score, risk_level: score >= 70 ? 'High' : score >= 35 ? 'Medium' : 'Low', reasons: [...new Set(reasons)], is_anomaly: score >= 35 ? 1 : 0, ml_used: Boolean(modelRisk), ml_score: modelRisk?.risk_score ?? null, factors: { average_amount: Math.round(avg * 100) / 100, recipient_familiar: Boolean(familiar?.count), transfers_last_hour: recent?.count || 0, irregular_timing: hour < 6 || hour >= 23 } };
};

const findReceiver = async (number, ifsc) => get(
  `SELECT a.id, a.user_id, a.bank_name, a.account_number, a.balance, u.name AS user_name
   FROM accounts a JOIN users u ON u.id = a.user_id
   WHERE a.raw_account_number_hash = ? AND UPPER(COALESCE(a.routing_number, '')) = UPPER(?) AND COALESCE(a.is_active, 1) = 1`,
  [accountHash(number), String(ifsc).trim()]
);

router.get('/', verifyToken, async (req, res) => {
  try {
    const transfers = await query(`SELECT t.id, t.from_account_id, a.bank_name AS from_bank, a.account_number AS from_account, t.to_account_name, t.to_account_number, t.to_routing_number, t.amount, t.note, t.risk_level, t.risk_score, t.status, t.created_at FROM transfers t JOIN accounts a ON t.from_account_id = a.id WHERE t.user_id = ? ORDER BY t.created_at DESC`, [req.user.id]);
    res.json(transfers);
  } catch (error) { res.status(500).json({ error: 'Failed to retrieve transfer history.' }); }
});

router.post('/check-risk', verifyToken, async (req, res) => {
  const { fromAccountId, toAccountName, toAccountNumber, toRoutingNumber, amount } = req.body;
  const numericAmount = Number(amount);
  if (!fromAccountId || !toAccountName || !toAccountNumber || !toRoutingNumber || !Number.isFinite(numericAmount) || numericAmount <= 0) return res.status(400).json({ error: 'Complete all recipient details and enter a positive amount.' });
  try {
    const sender = await get('SELECT id, user_id, balance FROM accounts WHERE id = ? AND user_id = ? AND COALESCE(is_active, 1) = 1', [fromAccountId, req.user.id]);
    if (!sender) return res.status(404).json({ error: 'Sending account was not found.' });
    if (sender.balance < numericAmount) return res.status(400).json({ error: 'Insufficient funds for this transfer.' });
    const receiver = await findReceiver(toAccountNumber, toRoutingNumber);
    if (!receiver) return res.status(404).json({ error: 'No active FraudShield account matches this account number and IFSC.' });
    res.json(await riskForTransfer({ sender, receiver, amount: numericAmount, receiverNumber: toAccountNumber }));
  } catch (error) { console.error('Transfer risk check error:', error); res.status(500).json({ error: 'Failed to calculate transfer risk.' }); }
});

router.post('/', verifyToken, async (req, res) => {
  const { fromAccountId, toAccountName, toAccountNumber, toRoutingNumber, amount, note, overrideConfirmed } = req.body;
  const numericAmount = Number(amount);
  if (!fromAccountId || !toAccountName || !toAccountNumber || !toRoutingNumber || !Number.isFinite(numericAmount) || numericAmount <= 0) return res.status(400).json({ error: 'Missing or invalid transfer details.' });
  try {
    const result = await withTransaction(async () => {
      const sender = await get('SELECT a.id, a.user_id, a.bank_name, a.account_number, a.balance, u.name AS user_name FROM accounts a JOIN users u ON u.id = a.user_id WHERE a.id = ? AND a.user_id = ? AND COALESCE(a.is_active, 1) = 1', [fromAccountId, req.user.id]);
      if (!sender) throw Object.assign(new Error('Originating account not found.'), { status: 404 });
      if (sender.balance < numericAmount) throw Object.assign(new Error('Insufficient account balance.'), { status: 400 });
      const receiver = await findReceiver(toAccountNumber, toRoutingNumber);
      if (!receiver) throw Object.assign(new Error('No active FraudShield account matches this account number and IFSC.'), { status: 404 });
      const risk = await riskForTransfer({ sender, receiver, amount: numericAmount, receiverNumber: toAccountNumber });
      if ((risk.risk_level === 'High' || risk.risk_level === 'Medium') && !overrideConfirmed) return { requiresOverride: true, risk };

      const timestamp = asTimestamp();
      const transferId = uuidv4();
      const senderTransactionId = uuidv4();
      const receiverTransactionId = uuidv4();
      const senderDescription = `Sent to ${receiver.user_name}${note ? ` — ${note}` : ''}`;
      const receiverDescription = `Received from ${sender.user_name}${note ? ` — ${note}` : ''}`;
      const status = risk.risk_level === 'High' ? 'Flagged as Fraud' : risk.risk_level === 'Medium' ? 'Pending' : 'Transferred';
      await run('UPDATE accounts SET balance = balance - ? WHERE id = ? AND balance >= ?', [numericAmount, sender.id, numericAmount]);
      await run('UPDATE accounts SET balance = balance + ? WHERE id = ?', [numericAmount, receiver.id]);
      await run(`INSERT INTO transfers (id, user_id, from_account_id, to_account_name, to_account_number, to_routing_number, amount, note, risk_level, risk_score, risk_reason, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [transferId, sender.user_id, sender.id, receiver.user_name, toAccountNumber, toRoutingNumber, numericAmount, note || null, risk.risk_level, risk.risk_score, risk.reasons.join('; '), 'Success', timestamp]);
      await run(`INSERT INTO transactions (id, statement_id, account_id, date, description, amount, type, category, status, risk_score, is_fraud, is_anomaly, fraud_reason) VALUES (?, NULL, ?, ?, ?, ?, 'debit', 'Transfer', ?, ?, 0, ?, ?)`, [senderTransactionId, sender.id, timestamp, senderDescription, numericAmount, status, risk.risk_score, risk.is_anomaly, risk.reasons.join('; ')]);
      await run(`INSERT INTO transactions (id, statement_id, account_id, date, description, amount, type, category, status, risk_score, is_fraud, is_anomaly, fraud_reason) VALUES (?, NULL, ?, ?, ?, ?, 'credit', 'Transfer', 'Transferred', ?, 0, ?, ?)`, [receiverTransactionId, receiver.id, timestamp, receiverDescription, numericAmount, risk.risk_score, risk.is_anomaly, `Matched transfer ${transferId}`]);
      return { transferId, timestamp, risk, senderBalance: sender.balance - numericAmount, receiverBalance: receiver.balance + numericAmount, receiverName: receiver.user_name };
    });
    if (result.requiresOverride) return res.status(202).json({ warning: 'Transaction flagged as elevated risk.', risk_level: result.risk.risk_level, risk_score: result.risk.risk_score, reasons: result.risk.reasons, requires_override: true });
    res.json({ message: 'Transfer completed successfully.', ...result });
  } catch (error) {
    console.error('Execute transfer error:', error);
    res.status(error.status || 500).json({ error: error.message || 'Transfer transaction processing failed.' });
  }
});

module.exports = router;
