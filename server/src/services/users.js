import { randomUUID } from 'node:crypto'
import { db } from '../config/database.js'

const OWN_COLUMNS = 'id, name, username, email, avatar, bio, role, created_at AS createdAt'

const initialsOf = name => name.split(/\s+/).map(part => [...part][0]).slice(0, 2).join('').toUpperCase()

/** What is needed to decide whether a token is still good. */
export function findSession(id) {
  return db.prepare('SELECT id, role, suspended_at AS suspendedAt, token_version AS tokenVersion FROM users WHERE id = ?').get(id)
}

/** The account as its owner sees it. Never includes the password hash. */
export function findOwnProfile(id) {
  return db.prepare(`SELECT ${OWN_COLUMNS} FROM users WHERE id = ?`).get(id)
}

export function findCredentials(column, value) {
  if (!['id', 'email'].includes(column)) throw new Error('Unsupported column')
  return db.prepare(`SELECT id, password_hash AS passwordHash, suspended_at AS suspendedAt, token_version AS tokenVersion FROM users WHERE ${column} = ? COLLATE NOCASE`).get(value)
}

const isDuplicate = error => error.code === 'SQLITE_CONSTRAINT_UNIQUE'

/** Returns the new id, or null when the email or username is taken. */
export function createUser({ name, username, email, passwordHash }) {
  const id = randomUUID()
  try {
    db.prepare('INSERT INTO users (id, name, username, email, password_hash, avatar) VALUES (?, ?, ?, ?, ?, ?)').run(id, name, username, email, passwordHash, initialsOf(name))
    return id
  } catch (error) {
    if (isDuplicate(error)) return null
    throw error
  }
}

/** Returns false when the username is taken. */
export function updateProfile(id, { name, username, bio }) {
  try {
    db.prepare('UPDATE users SET name = ?, username = ?, bio = ?, avatar = ? WHERE id = ?').run(name, username, bio, initialsOf(name), id)
    return true
  } catch (error) {
    if (isDuplicate(error)) return false
    throw error
  }
}

/** Also ends every existing session, by raising the token version. */
export function changePassword(id, passwordHash) {
  db.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(passwordHash, id)
}

export function countActivity(id) {
  return db.prepare(`SELECT COUNT(DISTINCT p.conversation_id) AS chats,
      COUNT(CASE WHEN m.sender_id = p.user_id THEN 1 END) AS sent,
      COUNT(CASE WHEN m.sender_id != p.user_id THEN 1 END) AS received,
      COUNT(CASE WHEN m.sender_id != p.user_id AND m.read_at IS NULL THEN 1 END) AS unread
    FROM conversation_participants p LEFT JOIN messages m ON m.conversation_id = p.conversation_id
    WHERE p.user_id = ?`).get(id)
}
