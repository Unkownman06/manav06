const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { initDb, run, get, query } = require('./src/db');
const transferRouter = require('./src/routes/transfers');

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const handler = (path, method = 'post') => {
  const route = transferRouter.stack.find((layer) => layer.route?.path === path && layer.route.methods[method]);
  return route.route.stack[route.route.stack.length - 1].handle;
};
const call = (fn, req) => new Promise((resolve, reject) => {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { resolve({ status: this.statusCode, body }); } };
  Promise.resolve(fn(req, res)).catch(reject);
});

(async () => {
  await initDb();
  const senderUserId = uuidv4(), receiverUserId = uuidv4(), senderAccountId = uuidv4(), receiverAccountId = uuidv4();
  const senderNumber = '700000000001', receiverNumber = '700000000002', ifsc = 'TEST0000001';
  try {
    await run('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)', [senderUserId, 'Asha Sender', `${senderUserId}@test.local`, 'not-used']);
    await run('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)', [receiverUserId, 'Ravi Receiver', `${receiverUserId}@test.local`, 'not-used']);
    await run('INSERT INTO accounts (id, user_id, bank_name, account_number, raw_account_number_hash, account_type, routing_number, balance) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [senderAccountId, senderUserId, 'Sender Bank', '•••• 0001', hash(senderNumber), 'Savings', ifsc, 1000]);
    await run('INSERT INTO accounts (id, user_id, bank_name, account_number, raw_account_number_hash, account_type, routing_number, balance) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [receiverAccountId, receiverUserId, 'Receiver Bank', '•••• 0002', hash(receiverNumber), 'Savings', ifsc, 250]);
    const request = { user: { id: senderUserId }, body: { fromAccountId: senderAccountId, toAccountName: 'Ignored Client Name', toAccountNumber: receiverNumber, toRoutingNumber: ifsc, amount: 200, note: 'Atomic test', overrideConfirmed: false } };
    const risk = await call(handler('/check-risk'), request);
    if (risk.status !== 200 || !risk.body.factors || typeof risk.body.risk_score !== 'number') throw new Error('Risk scoring did not return the required factors.');
    const transfer = await call(handler('/'), request);
    if (transfer.status !== 200) throw new Error(`Transfer failed: ${transfer.body.error}`);
    const sender = await get('SELECT balance FROM accounts WHERE id = ?', [senderAccountId]);
    const receiver = await get('SELECT balance FROM accounts WHERE id = ?', [receiverAccountId]);
    const entries = await query("SELECT account_id, description, amount, type, date FROM transactions WHERE account_id IN (?, ?) ORDER BY date", [senderAccountId, receiverAccountId]);
    if (Number(sender.balance) !== 800 || Number(receiver.balance) !== 450) throw new Error(`Balances were not updated atomically: ${sender.balance}, ${receiver.balance}.`);
    if (entries.length !== 2 || entries[0].date !== entries[1].date || !entries.some((entry) => entry.description.includes('Sent to Ravi Receiver')) || !entries.some((entry) => entry.description.includes('Received from Asha Sender'))) throw new Error('Matching sender/receiver transaction records were not created.');
    console.log('Atomic transfer passed: sender debited, receiver credited, and matched histories recorded.');
  } finally {
    await run('DELETE FROM transactions WHERE account_id IN (?, ?)', [senderAccountId, receiverAccountId]);
    await run('DELETE FROM accounts WHERE id IN (?, ?)', [senderAccountId, receiverAccountId]);
    await run('DELETE FROM users WHERE id IN (?, ?)', [senderUserId, receiverUserId]);
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
