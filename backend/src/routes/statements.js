const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { run, query, get, withTransaction } = require('../db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const parseRows = (input) => {
  const rows = []; let row = []; let value = ''; let quoted = false;
  const text = String(input).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { value += '"'; i += 1; } else quoted = !quoted;
    } else if (char === ',' && !quoted) { row.push(value.trim()); value = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(value.trim()); if (row.some((cell) => cell !== '')) rows.push(row);
      row = []; value = '';
    } else value += char;
  }
  row.push(value.trim()); if (row.some((cell) => cell !== '')) rows.push(row);
  if (quoted) throw new Error('CSV contains an unclosed quoted value.');
  return rows;
};
const numberValue = (value) => {
  if (value == null) return 0;

  let text = String(value).trim();

  text = text.replace(/[₹$€£,]/g, "");

  if (/^\(.*\)$/.test(text)) {
    text = "-" + text.slice(1, -1);
  }

  return parseFloat(text) || 0;
};
const parseDate = (value) => {
  if (!value) return null;

  const text = String(value).trim();
  const direct = new Date(text);
  if (/^\d{4}[-/.]/.test(text) || /[a-z]/i.test(text)) return Number.isNaN(direct.getTime()) ? null : direct;
  const match = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?$/);
  if (!match) return Number.isNaN(direct.getTime()) ? null : direct;
  const [, first, second, year, time] = match;
  const a = Number(first); const b = Number(second);
  // DD/MM is the default for ambiguous numeric dates; MM-DD works when only that is possible.
  const day = a > 12 ? a : (b > 12 ? b : a);
  const month = a > 12 ? b : (b > 12 ? a : b);
  const normalized = `${year.length === 2 ? `20${year}` : year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}${time ? `T${time}` : ''}`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};
const normalizeHeader = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[_-]/g, " ")
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const pick = (headers, aliases, mapping) => {
  if (mapping) return mapping;

  const normalized = headers.map((h) => ({
    original: h,
    clean: normalizeHeader(h),
  }));

  for (const alias of aliases) {
    const a = normalizeHeader(alias);

    const match = normalized.find(
      (h) =>
        h.clean === a ||
        h.clean.includes(a) ||
        a.includes(h.clean)
    );

    if (match) return match.original;
  }

  return null;
};
const categoryFor = (description) => /upi|transfer|wire|neft|imps/i.test(description) ? 'Transfer' : /atm|cash/i.test(description) ? 'Cash' : /salary|payroll/i.test(description) ? 'Income' : 'Statement import';

const parseAmount = (value) => {
  if (value == null || String(value).trim() === '') return 0;
  let text = String(value).trim().replace(/[^0-9.\-()]/g, '');
  if (/^\(.*\)$/.test(text)) text = `-${text.slice(1, -1)}`;
  const amount = Number(text);
  return Number.isFinite(amount) ? amount : NaN;
};

const parseCsv = (buffer, mapping = {}) => {
  const csvRows = parseRows(buffer.toString('utf8'));
  if (csvRows.length < 2) throw new Error('CSV must contain a header row and at least one transaction.');
  const headers = csvRows[0];
  const dateColumn = pick(headers, [
  "date",
  "transaction date",
  "txn date",
  "value date"
], mapping.date);

const descriptionColumn = pick(headers, [
  "description",
  "narration",
  "merchant",
  "detail",
  "details",
  "remarks",
  "particulars"
], mapping.description);

// A broad "amount" match must not accidentally claim Debit Amount or Credit Amount.
const amountColumn = mapping.amount || headers.find((header) => ['amount', 'transaction amount'].includes(normalizeHeader(header))) || null;

const debitColumn = pick(headers, [
  "debit",
  "withdrawal",
  "withdrawal amount",
  "debit amount",
  "dr amount"
], mapping.debit);

const creditColumn = pick(headers, [
  "credit",
  "deposit",
  "credit amount",
  "deposit amount",
  "cr amount"
], mapping.credit);

const balanceColumn = pick(headers, [
  "balance",
  "closing balance"
], mapping.balance);

const typeColumn = pick(headers, [
  "type",
  "dr/cr",
  "transaction type"
], mapping.type);
  if (!dateColumn || !descriptionColumn || (!amountColumn && !debitColumn && !creditColumn)) throw new Error('CSV needs Date, Description, and Amount or Debit/Credit columns.');
  const failures = []; const transactions = [];
  csvRows.slice(1).forEach((cells, index) => {
    const rowNumber = index + 2;
    const row = Object.fromEntries(headers.map((header, cellIndex) => [header, cells[cellIndex] || '']));
    const rawDate = row[dateColumn];
    const parsedDate = parseDate(rawDate);
    const description = String(row[descriptionColumn] || '').trim();
    const debit = debitColumn ? parseAmount(row[debitColumn]) : 0;
    const credit = creditColumn ? parseAmount(row[creditColumn]) : 0;
    const amount = amountColumn ? parseAmount(row[amountColumn]) : (Number.isFinite(credit) && credit !== 0 ? credit : debit);
    if (!parsedDate || !description || !Number.isFinite(amount) || amount === 0) {
      failures.push({ row: rowNumber, reason: !parsedDate ? 'Invalid or missing date' : !description ? 'Missing description' : 'Invalid or zero amount' });
      return;
    }
    const typeText = String(row[typeColumn] || '').toLowerCase();
    const type = typeText.includes('cr') || typeText.includes('credit') || (creditColumn && credit > 0) || (!debitColumn && amount > 0) ? 'credit' : 'debit';
    const absoluteAmount = Math.abs(amount);
    const timeMatch = String(rawDate).match(/(?:T|\s)(\d{1,2}:\d{2}(?::\d{2})?)/);
    const time = timeMatch ? (timeMatch[1].length === 5 ? `${timeMatch[1]}:00` : timeMatch[1]) : '12:00:00';
    transactions.push({ row: rowNumber, date: `${parsedDate.toISOString().slice(0, 10)} ${time}`, description, amount: absoluteAmount, type, debit: type === 'debit' ? absoluteAmount : 0, credit: type === 'credit' ? absoluteAmount : 0, balance: balanceColumn ? parseAmount(row[balanceColumn]) : undefined, category: categoryFor(description) });
  });
  Object.defineProperty(transactions, 'failedRows', { value: failures, enumerable: false });
  Object.defineProperty(transactions, 'headers', { value: headers, enumerable: false });
  return transactions;
};

const analyzeTransactions = async (accountId, transactions) => {
  const amounts = transactions.map((transaction) => transaction.amount);
  const mean = amounts.reduce((sum, amount) => sum + amount, 0) / Math.max(amounts.length, 1);
  const deviation = Math.sqrt(amounts.reduce((sum, amount) => sum + (amount - mean) ** 2, 0) / Math.max(amounts.length, 1));
  const known = await query('SELECT date, description, amount, type FROM transactions WHERE account_id = ? ORDER BY date DESC LIMIT 500', [accountId]);
  const blacklist = String(process.env.BLACKLISTED_ACCOUNTS || 'mule,suspect,blacklist,fraud').toLowerCase().split(',').filter(Boolean);
  const seen = new Map();
  const ordered = [...transactions].sort((a, b) => new Date(a.date) - new Date(b.date));
  const flags = [];
  ordered.forEach((transaction, index) => {
    const reasons = [];
    const key = `${transaction.date}|${transaction.description.toLowerCase()}|${transaction.amount}|${transaction.type}`;
    const existingDuplicate = known.some((item) => item.date === transaction.date && item.description === transaction.description && Number(item.amount) === transaction.amount && item.type === transaction.type);
    if (seen.has(key) || existingDuplicate) reasons.push('Duplicate transaction matches another imported or existing record.');
    seen.set(key, true);
    if (deviation && transaction.amount > mean + (2 * deviation)) reasons.push(`Unusual amount: ₹${transaction.amount.toLocaleString('en-IN')} is a statistical outlier for this statement.`);
    if (blacklist.some((term) => transaction.description.toLowerCase().includes(term))) reasons.push('Transaction references a flagged or blacklisted beneficiary/keyword.');
    const description = transaction.description.toLowerCase();
    if (/\batm\b|cash withdrawal/.test(description) && transaction.amount >= 10000) reasons.push('Large ATM/cash withdrawal detected; cash transactions are harder to recover.');
    if (/\bupi\b|imps|neft|wire|transfer/.test(description) && transaction.amount >= 50000) reasons.push('High-value instant transfer detected in transaction description.');
    if (/salary|payroll|refund|reversal/.test(description)) reasons.push('Recognized salary/refund wording is a normalizing signal.');
    const hour = new Date(transaction.date.replace(' ', 'T')).getHours();
    if (hour < 5 || hour >= 23) reasons.push('Transaction occurred at an irregular time.');
    const previous = ordered[index - 1];
    if (previous && transaction.category === 'Transfer' && previous.category === 'Transfer' && Math.abs(new Date(transaction.date.replace(' ', 'T')) - new Date(previous.date.replace(' ', 'T'))) <= 10 * 60 * 1000) reasons.push('Rapid repeated transfer detected within ten minutes.');
    const score = Math.max(0, Math.min(100, reasons.reduce((total, reason) => total + (reason.startsWith('Duplicate') ? 30 : reason.startsWith('Unusual') ? 35 : reason.startsWith('Transaction references') ? 45 : reason.startsWith('Large ATM') ? 25 : reason.startsWith('High-value') ? 30 : reason.startsWith('Recognized') ? -15 : reason.startsWith('Rapid') ? 30 : 15), 0)));
    transaction.risk_score = score; transaction.reasons = reasons; transaction.is_anomaly = reasons.length ? 1 : 0;
    if (reasons.length) flags.push({ date: transaction.date, description: transaction.description, amount: transaction.amount, type: transaction.type, risk_score: score, severity: score >= 70 ? 'high' : score >= 35 ? 'medium' : 'low', reasons });
  });
  const highestFlagScore = Math.max(0, ...flags.map((flag) => flag.risk_score));
  const overallRiskScore = Math.min(100, Math.round((highestFlagScore * 0.75) + ((flags.length / transactions.length) * 25)));
  return { overallRiskScore, flaggedTransactions: flags };
};

router.get('/', verifyToken, async (req, res) => {
  try { res.json(await query(`SELECT s.id, s.account_id, a.bank_name, a.account_number, s.filename, s.upload_date, s.start_date, s.end_date, s.status, s.transaction_count, s.fraud_count FROM statements s JOIN accounts a ON s.account_id = a.id WHERE a.user_id = ? ORDER BY s.upload_date DESC`, [req.user.id])); }
  catch (error) { res.status(500).json({ error: 'Failed to retrieve statement logs.' }); }
});
router.get('/:id/transactions', verifyToken, async (req, res) => {
  try { const statement = await get('SELECT s.id FROM statements s JOIN accounts a ON a.id = s.account_id WHERE s.id = ? AND a.user_id = ?', [req.params.id, req.user.id]); if (!statement) return res.status(404).json({ error: 'Statement not found or access denied.' }); res.json(await query('SELECT * FROM transactions WHERE statement_id = ? ORDER BY date DESC, id DESC', [req.params.id])); }
  catch (error) { res.status(500).json({ error: 'Failed to fetch statement transactions.' }); }
});

// Parsing is separated from import so people can review exactly what will be saved.
router.post('/preview', verifyToken, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'A CSV file is required.' });
  if (!/\.csv$/i.test(req.file.originalname)) return res.status(400).json({ error: 'Only CSV bank statements are supported.' });
  try {
    const transactions = parseCsv(req.file.buffer, req.body.mappingJson ? JSON.parse(req.body.mappingJson) : {});
    res.json({ transactions, failedRows: transactions.failedRows, headers: transactions.headers });
  } catch (error) { res.status(400).json({ error: error.message || 'Failed to parse CSV.' }); }
});

router.post('/upload', verifyToken, upload.single('file'), async (req, res) => {
  if (!req.body.accountId || !req.file) return res.status(400).json({ error: 'Account ID and CSV file are required.' });
  if (!/\.csv$/i.test(req.file.originalname)) return res.status(400).json({ error: 'Only CSV bank statements are supported for risk analysis.' });
  try {
    const account = await get('SELECT id FROM accounts WHERE id = ? AND user_id = ?', [req.body.accountId, req.user.id]);
    if (!account) return res.status(404).json({ error: 'Linked account not found.' });
    let transactions = parseCsv(req.file.buffer, req.body.mappingJson ? JSON.parse(req.body.mappingJson) : {});
    const selectedRows = req.body.selectedRows ? JSON.parse(req.body.selectedRows).map(Number) : null;
    if (selectedRows) transactions = transactions.filter((transaction) => selectedRows.includes(transaction.row));
    if (!transactions.length) return res.status(400).json({ error: 'No valid transactions were found in this CSV.' });
    const analysis = await analyzeTransactions(account.id, transactions);
    const statementId = uuidv4();
    const dates = transactions.map((transaction) => new Date(transaction.date)).filter((date) => !Number.isNaN(date.getTime()));
    await withTransaction(async () => {

  // Create the statement FIRST
  await run(
    'INSERT INTO statements (id, account_id, filename, start_date, end_date, status, transaction_count, fraud_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [
      statementId,
      account.id,
      req.file.originalname,
      dates.length ? new Date(Math.min(...dates)).toISOString().slice(0, 10) : null,
      dates.length ? new Date(Math.max(...dates)).toISOString().slice(0, 10) : null,
      'analyzed',
      transactions.length,
      analysis.flaggedTransactions.length
    ]
  );

  // Insert all transactions
  for (const transaction of transactions) {
    const status =
      transaction.risk_score >= 70
        ? 'Flagged as Fraud'
        : transaction.risk_score >= 35
        ? 'Pending'
        : 'Transferred';

    await run(
      `INSERT INTO transactions
      (id, statement_id, account_id, date, description, amount, type, category, status, risk_score, is_fraud, is_anomaly, fraud_reason)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uuidv4(),
        statementId,
        account.id,
        transaction.date,
        transaction.description,
        transaction.amount,
        transaction.type,
        transaction.category,
        status,
        transaction.risk_score,
        transaction.risk_score >= 70 ? 1 : 0,
        transaction.is_anomaly,
        transaction.reasons.join(' ')
      ]
    );
  }

  // Update latest balance
  const latest = [...transactions]
    .filter(t => t.balance !== undefined)
    .sort((a, b) => new Date(b.date) - new Date(a.date))[0];

  if (latest) {
    await run(
      'UPDATE accounts SET balance = ? WHERE id = ?',
      [latest.balance, account.id]
    );
  }
});
    res.status(201).json({ message: 'Statement analyzed and imported.', statementId, insertedTransactions: transactions.length, overallRiskScore: analysis.overallRiskScore, flaggedTransactions: analysis.flaggedTransactions, failedRows: transactions.failedRows || [] });
  } catch (error) { console.error('Statement upload error:', error); res.status(400).json({ error: error.message || 'Failed to process statement CSV.' }); }
});
router.delete('/:id', verifyToken, async (req, res) => {
  try { const statement = await get('SELECT s.id FROM statements s JOIN accounts a ON a.id = s.account_id WHERE s.id = ? AND a.user_id = ?', [req.params.id, req.user.id]); if (!statement) return res.status(404).json({ error: 'Statement not found or access denied.' }); await withTransaction(async () => { await run('DELETE FROM transactions WHERE statement_id = ?', [req.params.id]); await run('DELETE FROM statements WHERE id = ?', [req.params.id]); }); res.json({ message: 'Statement records deleted successfully.' }); }
  catch (error) { res.status(500).json({ error: 'Failed to delete statement log.' }); }
});

router._parseCsv = parseCsv;
router._analyzeTransactions = analyzeTransactions;
module.exports = router;
