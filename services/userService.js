const { db, admin, auth } = require('../config/firebase');
const { Timestamp } = require('firebase-admin/firestore');

const COLLECTION = 'users';

/**
 * Create a user
 */
async function createUser(data) {
  const now = Timestamp.now();
  const docRef = await db.collection(COLLECTION).add({
    ...data,
    tier: data.tier || 'free',
    createdAt: now,
    updatedAt: now,
  });
  const snapshot = await docRef.get();
  return { id: docRef.id, ...snapshot.data() };
}

/**
 * Get a single user by ID
 */
async function getUserById(id) {
  const doc = await db.collection(COLLECTION).doc(id).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

/**
 * List users (with optional filters)
 */
async function listUsers({ tier, limit = 50 } = {}) {
  let query = db.collection(COLLECTION).limit(Number(limit));
  if (tier) query = query.where('tier', '==', tier);

  const snapshot = await query.get();
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

/**
 * Update a user
 */
async function updateUser(id, updates) {
  const docRef = db.collection(COLLECTION).doc(id);
  const doc = await docRef.get();
  if (!doc.exists) return null;

  await docRef.update({
    ...updates,
    updatedAt: Timestamp.now(),
  });

  const updated = await docRef.get();
  return { id: updated.id, ...updated.data() };
}

/**
 * Delete a user
 */
async function deleteUser(id) {
  const docRef = db.collection(COLLECTION).doc(id);
  const doc = await docRef.get();
  if (!doc.exists) return false;

  await docRef.delete();
  return true;
}

module.exports = {
  createUser,
  getUserById,
  listUsers,
  updateUser,
  deleteUser,
};
