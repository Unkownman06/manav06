const { initDb, get } = require('./src/db');
const accountsRouter = require('./src/routes/accounts');

const getHandler = (path, method) => {
  const layer = accountsRouter.stack.find((item) => item.route?.path === path && item.route.methods[method]);
  return layer.route.stack[layer.route.stack.length - 1].handle;
};

const callHandler = (handler, req) => new Promise((resolve, reject) => {
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { resolve({ status: this.statusCode, body }); }
  };
  Promise.resolve(handler(req, res)).catch(reject);
});

const run = async () => {
  await initDb();
  const user = await get('SELECT id FROM users WHERE email = ?', ['demo@fraudshield.com']);
  if (!user) throw new Error('Demo user was not seeded.');

  const create = getHandler('/', 'post');
  const remove = getHandler('/:id', 'delete');
  const accountNumber = `9${Date.now().toString().slice(-11)}`;
  const details = { bankName: 'Verification Bank', accountNumber, accountType: 'Savings', routingNumber: 'HDFC0001234' };

  const rejected = await callHandler(create, { user, body: { ...details, password: 'wrong-password' } });
  if (rejected.status !== 401) throw new Error(`Expected rejected password to return 401; got ${rejected.status}.`);

  const created = await callHandler(create, { user, body: { ...details, password: 'Password@123' } });
  if (created.status !== 201 || !created.body.account?.id) throw new Error('Confirmed account creation failed.');
  if (created.body.account.balance !== 50000) throw new Error('New demo account did not receive its virtual starting balance.');
  if (created.body.account.accountNumber.includes(accountNumber.slice(0, -4))) throw new Error('Account number was not masked.');

  const deletionWithoutPassword = await callHandler(remove, { user, params: { id: created.body.account.id }, body: {} });
  if (deletionWithoutPassword.status !== 400) throw new Error('Deletion without password was not rejected.');

  const deleted = await callHandler(remove, { user, params: { id: created.body.account.id }, body: { password: 'Password@123' } });
  if (deleted.status !== 200) throw new Error('Confirmed account deactivation failed.');

  console.log('Account confirmation checks passed: incorrect password rejected, account created masked, and deactivation required confirmation.');
};

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
