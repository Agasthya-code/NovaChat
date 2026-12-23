import { randomUUID } from 'node:crypto'
import { db } from '../config/database.js'

const MESSAGE_COLUMNS = `id, conversation_id AS conversationId, sender_id AS senderId, content,
  created_at AS createdAt, delivered_at AS deliveredAt, read_at AS readAt`

// Two messages can arrive in the same millisecond. Giving each a later time than
// the one before keeps them in the order they were sent.
let lastTime = 0
function nextTimestamp() {
  lastTime = Math.max(Date.now(), lastTime + 1)
  return new Date(lastTime).toISOString()
}

/** The other person in a conversation, or undefined. */
export function findPeerId(conversationId, userId) {
  return db.prepare('SELECT user_id AS id FROM conversation_participants WHERE conversation_id = ? AND user_id != ?').get(conversationId, userId)?.id
}

/** Everyone who shares a chat with this user. */
export function listPeerIds(userId) {
  return db.prepare(`SELECT DISTINCT peer.user_id AS id FROM conversation_participants mine
    JOIN conversation_participants peer ON peer.conversation_id = mine.conversation_id AND peer.user_id != mine.user_id
    WHERE mine.user_id = ?`).all(userId).map(row => row.id)
}

export function createMessage({ conversationId, senderId, content, delivered }) {
  const createdAt = nextTimestamp()
  const message = { id: randomUUID(), conversationId, senderId, content, createdAt, deliveredAt: delivered ? createdAt : null, readAt: null }
  db.prepare('INSERT INTO messages (id, conversation_id, sender_id, content, created_at, delivered_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(message.id, conversationId, senderId, content, createdAt, message.deliveredAt)
  return message
}

/**
 * One page of messages, oldest first. `before` is the id of the oldest message
 * the client already has. Returns null when that id is not in this conversation.
 */
export function listMessages(conversationId, { limit, before }) {
  let older = ''
  const values = [conversationId]
  if (before) {
    const cursor = db.prepare('SELECT created_at AS createdAt, id FROM messages WHERE id = ? AND conversation_id = ?').get(before, conversationId)
    if (!cursor) return null
    older = 'AND (created_at, id) < (?, ?)'
    values.push(cursor.createdAt, cursor.id)
  }
  // Ask for one extra row: if it exists, there are more messages to load.
  const rows = db.prepare(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE conversation_id = ? ${older} ORDER BY created_at DESC, id DESC LIMIT ?`).all(...values, limit + 1)
  return { messages: rows.slice(0, limit).reverse(), hasMore: rows.length > limit }
}

/** Marks everything this user received in a conversation as read, and tells the sender. */
export function markRead(io, conversationId, userId) {
  const at = new Date().toISOString()
  const { changes } = db.prepare(`UPDATE messages SET read_at = ?, delivered_at = COALESCE(delivered_at, ?)
    WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL`).run(at, at, conversationId, userId)
  if (changes) io.to(`user:${findPeerId(conversationId, userId)}`).emit('message:status', { conversationId, status: 'read', at })
  return { updated: changes, readAt: at }
}

/** Marks messages that waited while this user was offline as delivered, and tells each sender. */
export function markWaitingDelivered(io, userId) {
  const at = new Date().toISOString()
  const rows = db.prepare(`UPDATE messages SET delivered_at = ?
    WHERE delivered_at IS NULL AND sender_id != ?
      AND conversation_id IN (SELECT conversation_id FROM conversation_participants WHERE user_id = ?)
    RETURNING conversation_id AS conversationId, sender_id AS senderId`).all(at, userId, userId)
  const senders = new Map(rows.map(row => [row.conversationId, row.senderId]))
  for (const [conversationId, senderId] of senders) io.to(`user:${senderId}`).emit('message:status', { conversationId, status: 'delivered', at })
}
