const express = require('express');
const {
  registerGuestDevice,
  addUserDeviceToken,
  sendMulticastToUser,
  removeUserDeviceToken,
  replaceUserDeviceToken,
  broadcastToTopic,
  sendToAllGuests,
} = require('../services/notificationService');
const { db } = require('../config/firebase');
const router = express.Router();

// POST /api/fcm/tokens  -> Register token
router.post('/tokens', async (req, res) => {
  try {
    const { userId, fcmToken, topic } = req.body;
    if (!userId || !fcmToken) {
      return res
        .status(400)
        .json({ error: 'userId and fcmToken are required' });
    }
    const result = await addUserDeviceToken(
      userId,
      fcmToken,
      topic || 'general_updates'
    );
    return res.status(201).json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/fcm/guest-token -> Save anonymous device token
router.post('/guest-tokens', async (req, res) => {
  try {
    const { fcmToken, platform } = req.body;
    if (!fcmToken) {
      return res.status(400).json({ error: 'fcmToken are required' });
    }
    const result = await registerGuestDevice(fcmToken, platform);
    return res.status(201).json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/fcm/tokens/:userId -> Read user's registered tokens
router.get('/tokens/:userId', async (req, res) => {
  try {
    const doc = await db.collection('users').doc(req.params.userId).get();
    const tokens = doc.exists ? doc.data().fcmTokens || [] : [];
    return res.json({ userId: req.params.userId, tokens });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/fcm/tokens -> Refresh/rotate token
router.put('/tokens', async (req, res) => {
  try {
    const { userId, oldToken, newToken, topic } = req.body;
    if (!userId || !newToken) {
      return res
        .status(400)
        .json({ error: 'userId and newToken are required' });
    }
    const result = await replaceUserDeviceToken(
      userId,
      oldToken,
      newToken,
      topic || 'general_updates'
    );
    return res.json({ updated: true, result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/fcm/tokens -> Remove token on logout
router.delete('/tokens', async (req, res) => {
  try {
    const { userId, fcmToken, topic } = req.body;
    if (!userId || !fcmToken) {
      return res
        .status(400)
        .json({ error: 'userId and fcmToken are required' });
    }
    const result = await removeUserDeviceToken(
      userId,
      fcmToken,
      topic || 'general_updates'
    );
    return res.json({ deleted: true, result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/fcm/send -> Send multicast notification to a user
router.post('/send', async (req, res) => {
  try {
    const { userId, title, body, data } = req.body;
    if (!userId || !title || !body) {
      return res
        .status(400)
        .json({ error: 'userId, title, and body are required' });
    }
    const result = await sendMulticastToUser(userId, title, body, data);
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/fcm/test-broadcast?topic=general_updates
router.get('/test-broadcast', async (req, res) => {
  try {
    const topic = req.query.topic || 'all_users'; //'general_updates';
    const messageId = await broadcastToTopic(
      topic,
      'This is a test title',
      'This is a test notification body',
      { screen: '/notifications', source: 'manual-test' }
    );

    return res.json({ sent: true, topic, messageId });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/fcm/test-guests
router.get('/test-guests', async (req, res) => {
  try {
    const messageId = await sendToAllGuests(
      'This is a test title',
      'This is a test notification body',
      { screen: '/notifications', source: 'manual-test' }
    );

    return res.json({ sent: true, topic: 'all_users', messageId });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
