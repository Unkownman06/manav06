const { initDb, get } = require('./src/db');
const statementRouter = require('./src/routes/statements');

(async () => {
  await initDb();
  const account = await get('SELECT id FROM accounts LIMIT 1');
  const csv = ['Date,Description,Amount,Balance',
    '2026-07-01 01:00,UPI MULE BENEFICIARY,-10000,9000',
    '2026-07-01 01:02,UPI TRANSFER TO MERCHANT,-100,8900',
    '2026-07-01 12:00,RECURRING DEBIT,-100,8800',
    '2026-07-01 12:00,RECURRING DEBIT,-100,8700',
    '2026-07-02 12:00,RECURRING DEBIT,-100,8600',
    '2026-07-03 12:00,RECURRING DEBIT,-100,8500',
    '2026-07-04 12:00,RECURRING DEBIT,-100,8400'].join('\n');
  const parsed = statementRouter._parseCsv(Buffer.from(csv));
  const representativeCsv = [' Transaction Date , Merchant Details , DEBIT AMOUNT , credit amount',
    '31/07/2026,"ATM, CENTRAL","$1,200.00",',
    '08-01-2026,SALARY CREDIT,,"$5,000.00"',
    'not-a-date,Malformed row,$20,'].join('\n');
  const representative = statementRouter._parseCsv(Buffer.from(representativeCsv));
  if (representative.length !== 2 || representative[0].debit !== 1200 || representative[1].credit !== 5000 || representative.failedRows.length !== 1) {
    throw new Error('Flexible CSV parsing did not return expected transactions and row diagnostics.');
  }
  const report = await statementRouter._analyzeTransactions(account.id, parsed);
  const reasons = report.flaggedTransactions.flatMap((transaction) => transaction.reasons).join(' ');
  for (const phrase of ['Unusual amount', 'Duplicate transaction', 'Rapid repeated transfer', 'blacklisted', 'irregular time']) {
    if (!reasons.toLowerCase().includes(phrase.toLowerCase())) throw new Error(`Missing expected risk indicator: ${phrase}`);
  }
  if (!report.overallRiskScore || !report.flaggedTransactions.length) throw new Error('Risk report was not populated.');
  console.log(`Statement risk analysis passed: ${report.flaggedTransactions.length} flagged transactions, overall score ${report.overallRiskScore}.`);
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
