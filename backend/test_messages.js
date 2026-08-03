const { v4: uuidv4 } = require('uuid');
const { initDb, run, get } = require('./src/db');
const messagesRouter = require('./src/routes/messages');

const handler = (path, method) => {
  const route = messagesRouter.stack.find((layer) => layer.route?.path === path && layer.route.methods[method]);
  return route.route.stack[route.route.stack.length - 1].handle;
};
const call = (fn, req) => new Promise((resolve, reject) => {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { resolve({ status: this.statusCode, body }); } };
  Promise.resolve(fn(req, res)).catch(reject);
});

(async () => {
  await initDb();
  const senderId = uuidv4(), receiverId = uuidv4();
  try {
    await run('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)', [senderId, 'Chat Sender', `${senderId}@test.local`, 'unused']);
    await run('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)', [receiverId, 'Chat Receiver', `${receiverId}@test.local`, 'unused']);
    const sent = await call(handler('/', 'post'), { user: { id: senderId }, body: { receiverUserId: receiverId, messageText: 'Hello from the integration test.' } });
    if (sent.status !== 201) throw new Error('Message was not saved.');
    const history = await call(handler('/:userId', 'get'), { user: { id: receiverId }, params: { userId: senderId } });
    if (history.status !== 200 || history.body.messages.length !== 1 || history.body.messages[0].message_text !== 'Hello from the integration test.') throw new Error('Conversation history was not returned.');
    const marked = await call(handler('/:id/read', 'patch'), { user: { id: receiverId }, params: { id: sent.body.message.id } });
    const saved = await get('SELECT read_status FROM messages WHERE id = ?', [sent.body.message.id]);
    if (marked.status !== 200 || saved.read_status !== 1) throw new Error('Message read status was not updated.');
    console.log('Messages API passed: send, conversation retrieval, and read acknowledgement work.');
  } finally {
    await run('DELETE FROM messages WHERE sender_user_id IN (?, ?) OR receiver_user_id IN (?, ?)', [senderId, receiverId, senderId, receiverId]);
    await run('DELETE FROM users WHERE id IN (?, ?)', [senderId, receiverId]);
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
