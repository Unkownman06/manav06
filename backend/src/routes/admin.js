const express = require('express');
const { query, get } = require('../db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

const requireAdmin = async (req, res, next) => {
  try {
    const user = await get('SELECT email FROM users WHERE id = ?', [req.user.id]);
    const configuredAdmin = (process.env.ADMIN_EMAIL || 'demo@fraudshield.com').toLowerCase();
    if (!user || user.email.toLowerCase() !== configuredAdmin) return res.status(403).json({ error: 'Administrator access is required.' });
    next();
  } catch (error) {
    console.error('Admin authorization error:', error);
    res.status(500).json({ error: 'Unable to verify administrator access.' });
  }
};

const pageOptions = (req) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
  return { page, limit, offset: (page - 1) * limit };
};

router.get('/accounts', verifyToken, requireAdmin, async (req, res) => {
  const { page, limit, offset } = pageOptions(req);
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || 'all').toLowerCase();
  const filters = [];
  const params = [];
  if (search) {
    filters.push('(u.name LIKE ? OR a.bank_name LIKE ? OR a.account_number LIKE ?)');
    const match = `%${search}%`;
    params.push(match, match, match);
  }
  if (status === 'active' || status === 'inactive') {
    filters.push('a.is_active = ?');
    params.push(status === 'active' ? 1 : 0);
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  try {
    const totalRow = await get(`SELECT COUNT(*) AS total FROM accounts a JOIN users u ON u.id = a.user_id ${where}`, params);
    const accounts = await query(`SELECT a.id, u.name AS account_holder_name, a.account_number, a.bank_name, a.balance, COALESCE(a.is_active, 1) AS is_active FROM accounts a JOIN users u ON u.id = a.user_id ${where} ORDER BY a.created_at DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
    res.json({ items: accounts.map((account) => ({ ...account, account_number: `•••• ${String(account.account_number).slice(-4)}`, status: account.is_active ? 'active' : 'inactive' })), pagination: { page, limit, total: totalRow.total, totalPages: Math.max(Math.ceil(totalRow.total / limit), 1) } });
  } catch (error) {
    console.error('Admin accounts fetch error:', error);
    res.status(500).json({ error: 'Unable to retrieve accounts.' });
  }
});

router.get('/reports', verifyToken, requireAdmin, async (req, res) => {
  const { page, limit, offset } = pageOptions(req);
  const severity = String(req.query.severity || 'all').toLowerCase();
  const search = String(req.query.search || '').trim();
  const filters = ["(t.status = 'Flagged as Fraud' OR t.status = 'Pending' OR t.is_fraud = 1 OR t.risk_score >= 35)"];
  const params = [];
  if (severity === 'high') filters.push('t.risk_score >= 70');
  if (severity === 'medium') filters.push('t.risk_score >= 35 AND t.risk_score < 70');
  if (severity === 'low') filters.push('t.risk_score < 35');
  if (search) {
    filters.push('(t.description LIKE ? OR u.name LIKE ? OR a.bank_name LIKE ?)');
    const match = `%${search}%`;
    params.push(match, match, match);
  }
  const where = `WHERE ${filters.join(' AND ')}`;
  try {
    const totalRow = await get(`SELECT COUNT(*) AS total FROM transactions t JOIN accounts a ON a.id = t.account_id JOIN users u ON u.id = a.user_id ${where}`, params);
    const reports = await query(`SELECT t.id, t.date, t.description, t.amount, t.risk_score, t.fraud_reason, u.name AS account_holder_name, a.bank_name FROM transactions t JOIN accounts a ON a.id = t.account_id JOIN users u ON u.id = a.user_id ${where} ORDER BY t.risk_score DESC, t.date DESC LIMIT ? OFFSET ?`, [...params, limit, offset]);
    res.json({ items: reports.map((report) => ({ ...report, severity: report.risk_score >= 70 ? 'high' : report.risk_score >= 35 ? 'medium' : 'low' })), pagination: { page, limit, total: totalRow.total, totalPages: Math.max(Math.ceil(totalRow.total / limit), 1) } });
  } catch (error) {
    console.error('Admin reports fetch error:', error);
    res.status(500).json({ error: 'Unable to retrieve fraud reports.' });
  }
});

module.exports = router;
