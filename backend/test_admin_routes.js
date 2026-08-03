const { initDb } = require('./src/db');
const adminRouter = require('./src/routes/admin');

const routeHandler = (path) => {
  const route = adminRouter.stack.find((layer) => layer.route?.path === path);
  return route.route.stack[route.route.stack.length - 1].handle;
};
const call = (handler, query = {}) => new Promise((resolve, reject) => {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { resolve({ status: this.statusCode, body }); } };
  Promise.resolve(handler({ query }, res)).catch(reject);
});

(async () => {
  await initDb();
  const accounts = await call(routeHandler('/accounts'), { page: '1', limit: '5', status: 'all' });
  const reports = await call(routeHandler('/reports'), { page: '1', limit: '5', severity: 'all' });
  if (accounts.status !== 200 || !Array.isArray(accounts.body.items)) throw new Error('Admin accounts GET did not return a list.');
  if (accounts.body.items.some((account) => !account.account_number.startsWith('•••• '))) throw new Error('Admin accounts returned an unmasked account number.');
  if (reports.status !== 200 || !Array.isArray(reports.body.items)) throw new Error('Admin reports GET did not return a list.');
  if (reports.body.items.some((report) => !['low', 'medium', 'high'].includes(report.severity))) throw new Error('Admin reports did not include severity.');
  console.log(`Admin read-only routes passed: ${accounts.body.items.length} masked accounts and ${reports.body.items.length} severity-tagged reports returned.`);
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
