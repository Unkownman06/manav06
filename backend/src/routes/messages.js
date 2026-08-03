const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { run, get, query } = require('../db');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

router.post('/', verifyToken, async (req, res) => {
  const receiverUserId = String(req.body.receiverUserId || '').trim();
  const messageText = String(req.body.messageText || '').trim();
  if (!receiverUserId || !messageText) return res.status(400).json({ error: 'Receiver User ID and message text are required.' });
  if (messageText.length > 2000) return res.status(400).json({ error: 'Messages cannot exceed 2,000 characters.' });
  if (receiverUserId === req.user.id) return res.status(400).json({ error: 'You cannot start a conversation with yourself.' });
  try {
    const receiver = await get('SELECT id, name FROM users WHERE id = ?', [receiverUserId]);
    if (!receiver) return res.status(404).json({ error: 'No user was found with that User ID.' });
    const message = { id: uuidv4(), sender_user_id: req.user.id, receiver_user_id: receiver.id, message_text: messageText };
    await run('INSERT INTO messages (id, sender_user_id, receiver_user_id, message_text) VALUES (?, ?, ?, ?)', [message.id, message.sender_user_id, message.receiver_user_id, message.message_text]);
    const saved = await get('SELECT id, sender_user_id, receiver_user_id, message_text, timestamp, read_status FROM messages WHERE id = ?', [message.id]);
    res.status(201).json({ message: saved });
  } catch (error) { console.error('Message send error:', error); res.status(500).json({ error: 'Unable to send message.' }); }
});

router.get('/:userId', verifyToken, async (req, res) => {
  const otherUserId = req.params.userId;
  if (otherUserId === req.user.id) return res.status(400).json({ error: 'Select another user to view a conversation.' });
  try {
    const contact = await get(`SELECT u.id, u.name, u.email, CASE WHEN EXISTS (SELECT 1 FROM login_activity la WHERE la.user_id = u.id AND la.timestamp >= datetime('now', '-5 minutes')) THEN 1 ELSE 0 END AS is_online FROM users u WHERE u.id = ?`, [otherUserId]);
    if (!contact) return res.status(404).json({ error: 'No user was found with that User ID.' });
    const messages = await query(`SELECT id, sender_user_id, receiver_user_id, message_text, timestamp, read_status FROM messages WHERE (sender_user_id = ? AND receiver_user_id = ?) OR (sender_user_id = ? AND receiver_user_id = ?) ORDER BY timestamp ASC, id ASC`, [req.user.id, otherUserId, otherUserId, req.user.id]);
    res.json({ contact, messages });
  } catch (error) { console.error('Message history error:', error); res.status(500).json({ error: 'Unable to load conversation.' }); }
});

router.patch('/:id/read', verifyToken, async (req, res) => {
  try {
    const result = await run('UPDATE messages SET read_status = 1 WHERE id = ? AND receiver_user_id = ?', [req.params.id, req.user.id]);
    if (!result.changes) return res.status(404).json({ error: 'Unread message not found or access denied.' });
    res.json({ message: 'Message marked as read.' });
  } catch (error) { res.status(500).json({ error: 'Unable to update message status.' }); }
});

module.exports = router;
