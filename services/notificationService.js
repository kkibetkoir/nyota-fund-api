const { FieldValue } = require('firebase-admin/firestore');
const { initializeApp, cert } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');
const { getFirestore } = require('firebase-admin/firestore');

const serviceAccount = require('./serviceAccountKey.json');

initializeApp({
  credential: cert(serviceAccount),
});

const messaging = getMessaging();
const db = getFirestore();

/* Below are complete, reusable async functions handling token storage in Firestore alongside FCM topic management and messaging.*/

// Create: Register a Device Token & Subscribe to a Topic

/*Save a user's new FCM registration token to your database and optionally subscribe them to a broadcast topic. */

async function registerDeviceToken(
  userId,
  fcmToken,
  topic = 'general_updates'
) {
  // 1. Save token to Firestore
  await db
    .collection('users')
    .doc(userId)
    .set({ fcmToken, updatedAt: new Date() }, { merge: true });

  // 2. Subscribe token to an FCM topic
  const response = await messaging.subscribeToTopic([fcmToken], topic);
  return { saved: true, topicResponse: response };
}

// Read: Fetch Token & Send a Notification

/*Retrieve the stored token for a user and dispatch a push notification via messaging.send(). As noted by developers on Stack Overflow, you can also target topics directly instead of individual tokens. */

async function sendNotificationToUser(userId, title, body, dataPayload = {}) {
  // 1. Read token from Firestore
  const userDoc = await db.collection('users').doc(userId).get();
  if (!userDoc.exists || !userDoc.data().fcmToken) {
    throw new Error('FCM token not found for user');
  }

  const token = userDoc.data().fcmToken;

  // 2. Send FCM message (all data values must be strings)
  const message = {
    token,
    notification: { title, body },
    data: Object.fromEntries(
      Object.entries(dataPayload).map(([k, v]) => [k, String(v)])
    ),
  };

  return await messaging.send(message);
}

// Update: Refresh an Expired or Rotated Token

/*Client apps periodically refresh FCM tokens. Replace the old token in your database and migrate topic subscriptions. */

async function updateDeviceToken(
  userId,
  oldToken,
  newToken,
  topic = 'general_updates'
) {
  // 1. Update token in Firestore
  await db.collection('users').doc(userId).update({
    fcmToken: newToken,
    updatedAt: new Date(),
  });

  // 2. Unsubscribe old token and subscribe new token
  if (oldToken) {
    await messaging.unsubscribeFromTopic([oldToken], topic);
  }
  return await messaging.subscribeToTopic([newToken], topic);
}

// Delete: Remove Token on Logout & Unsubscribe

/*Clean up the token when a user logs out or uninstalls the app so you do not send notifications to stale devices. */

async function deleteDeviceToken(userId, fcmToken, topic = 'general_updates') {
  // 1. Remove token field from Firestore
  const { FieldValue } = require('firebase-admin/firestore');
  await db.collection('users').doc(userId).update({
    fcmToken: FieldValue.delete(),
  });

  // 2. Unsubscribe from FCM topic
  return await messaging.unsubscribeFromTopic([fcmToken], topic);
}

/*Building on the previous token-and-topic CRUD functions, here are advanced FCM operations in Node.js covering multi-device support, topic broadcasts and multicast sends, stale token cleanup, and Express REST routes.*/

//1. Multi-Device Support (Array of Tokens per User)

/*Real-world users often sign in on both web and mobile. Storing an array of tokens under users/{userId} prevents overwriting one device's token with another's.*/

// Add a device token without duplicating existing ones
async function addUserDeviceToken(userId, fcmToken, topic = 'general_updates') {
  await db
    .collection('users')
    .doc(userId)
    .set(
      {
        fcmTokens: FieldValue.arrayUnion(fcmToken),
        updatedAt: new Date(),
      },
      { merge: true }
    );

  return await messaging.subscribeToTopic([fcmToken], topic);
}

// Replace a rotated token inside the user's token array
async function replaceUserDeviceToken(
  userId,
  oldToken,
  newToken,
  topic = 'general_updates'
) {
  const userRef = db.collection('users').doc(userId);

  await db.runTransaction(async (tx) => {
    const doc = await tx.get(userRef);
    if (!doc.exists) return;

    const currentTokens = doc.data().fcmTokens || [];
    const updatedTokens = currentTokens
      .filter((t) => t !== oldToken)
      .concat(newToken);

    tx.update(userRef, {
      fcmTokens: [...new Set(updatedTokens)],
      updatedAt: new Date(),
    });
  });

  if (oldToken) {
    await messaging.unsubscribeFromTopic([oldToken], topic);
  }
  return await messaging.subscribeToTopic([newToken], topic);
}

// Remove a single device token (e.g., logging out of one phone)
async function removeUserDeviceToken(
  userId,
  fcmToken,
  topic = 'general_updates'
) {
  await db
    .collection('users')
    .doc(userId)
    .update({
      fcmTokens: FieldValue.arrayRemove(fcmToken),
      updatedAt: new Date(),
    });

  return await messaging.unsubscribeFromTopic([fcmToken], topic);
}

//2. Multicast Sends & Automatic Stale Token Cleanup

/* When sending to multiple devices with messaging.sendEachForMulticast(), FCM returns per-token errors such as messaging/registration-token-not-registered or messaging/invalid-registration-token. Cleaning those up automatically keeps your database healthy. */

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

async function sendMulticastToUser(userId, title, body, dataPayload = {}) {
  const userRef = db.collection('users').doc(userId);
  const userDoc = await userRef.get();

  if (!userDoc.exists) {
    throw new Error('User not found');
  }

  const tokens = userDoc.data().fcmTokens || [];
  if (tokens.length === 0) {
    return { successCount: 0, failureCount: 0, removedTokens: [] };
  }

  const response = await messaging.sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: Object.fromEntries(
      Object.entries(dataPayload).map(([k, v]) => [k, String(v)])
    ),
  });

  const staleTokens = [];
  response.responses.forEach((res, idx) => {
    if (!res.success && res.error && INVALID_TOKEN_CODES.has(res.error.code)) {
      staleTokens.push(tokens[idx]);
    }
  });

  if (staleTokens.length > 0) {
    await userRef.update({
      fcmTokens: FieldValue.arrayRemove(...staleTokens),
    });
  }

  return {
    successCount: response.successCount,
    failureCount: response.failureCount,
    removedTokens: staleTokens,
  };
}

//3. Topic Broadcasts & Platform-Specific Options

/*Use messaging.send() with topic to reach everyone subscribed to a channel, and attach android or apns configs when you need custom sounds, channels, or badges.*/

async function broadcastToTopic(topic, title, body, dataPayload = {}) {
  const message = {
    topic,
    notification: { title, body },
    data: Object.fromEntries(
      Object.entries(dataPayload).map(([k, v]) => [k, String(v)])
    ),
    android: {
      priority: 'high',
      notification: {
        channelId: 'default',
        sound: 'default',
      },
    },
    apns: {
      payload: {
        aps: {
          sound: 'default',
          badge: 1,
        },
      },
    },
  };

  return await messaging.send(message);
}

// 1.Topic Subscriptions (Easiest for Broadcasts)
/*If you want to send the same announcement, news alert, or promo to all guest users without storing tokens in your own database, subscribe the device directly to a topic from the mobile app.*/

//Use messaging.send() targeting the topic name instead of a token.
async function sendToAllGuests(title, body, dataPayload = {}) {
  return await messaging.send({
    topic: 'all_users',
    notification: { title, body },
    data: Object.fromEntries(
      Object.entries(dataPayload).map(([k, v]) => [k, String(v)])
    ),
  });
}

//2. Anonymous Device Token Collection (Best for Targeted Sends)

/*If you need to track active installs, send targeted notifications to specific guest devices, or link a guest device to an account later when they finally sign up, store tokens in a separate devices collection keyed by the FCM token itself (or a generated device UUID).*/

// POST /api/fcm/guest-token -> Save anonymous device token
async function registerGuestDevice(fcmToken, platform = 'android') {
  await db.collection('devices').doc(fcmToken).set(
    {
      fcmToken,
      platform,
      userId: null, // Null until the user logs in
      updatedAt: new Date(),
    },
    { merge: true }
  );

  // Optional: also subscribe to a general topic
  await messaging.subscribeToTopic([fcmToken], 'all_users');
  return { registered: true };
}

// Link the guest device when the user eventually logs in
async function linkDeviceToUser(fcmToken, userId) {
  await db.collection('devices').doc(fcmToken).set(
    {
      userId,
      updatedAt: new Date(),
    },
    { merge: true }
  );
}

module.exports = {
  registerDeviceToken,
  sendNotificationToUser,
  updateDeviceToken,
  deleteDeviceToken,
  addUserDeviceToken,//
  replaceUserDeviceToken,//
  removeUserDeviceToken,//
  sendMulticastToUser,//
  broadcastToTopic,
  sendToAllGuests,
  registerGuestDevice,
  linkDeviceToUser,
};
