// npm run import-sqlite [path to the old file]
// Copies accounts, chats, messages and reports from the old SQLite file into MongoDB.
// The SQLite file is opened for reading only. Running this twice adds nothing twice.
import Database from 'better-sqlite3'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Conversation } from '../models/Conversation.js'
import { Message } from '../models/Message.js'
import { Report } from '../models/Report.js'
import { User } from '../models/User.js'
import { withDatabase } from './withDatabase.js'

const path = process.argv[2] ? resolve(process.argv[2]) : resolve(dirname(fileURLToPath(import.meta.url)), '../../data/novachat.sqlite')
if (!existsSync(path)) {
  console.error(`There is no SQLite file at ${path}`)
  process.exit(1)
}

const old = new Database(path, { readonly: true, fileMustExist: true })
const hasTable = name => Boolean(old.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
const rows = table => hasTable(table) ? old.prepare(`SELECT * FROM ${table}`).all() : []
const later = (a, b) => a > b ? a : b

/** Adds a document only when its id is new. */
async function addNew(Model, { _id, ...fields }) {
  const result = await Model.updateOne({ _id }, { $setOnInsert: fields }, { upsert: true, timestamps: false })
  return result.upsertedCount === 1
}

await withDatabase(async () => {
  const added = { accounts: 0, chats: 0, messages: 0, reports: 0 }
  const skipped = []

  for (const row of rows('users')) {
    const username = row.username.toLowerCase()
    const email = row.email.toLowerCase()
    // Someone may have registered again in the new database before this import.
    if (await User.exists({ _id: { $ne: row.id }, $or: [{ username }, { email }] })) { skipped.push(username); continue }
    if (await addNew(User, {
      _id: row.id, name: row.name, username, email, passwordHash: row.password_hash, avatar: row.avatar, bio: row.bio ?? '', role: row.role ?? 'user',
      suspendedAt: row.suspended_at ? new Date(row.suspended_at) : null, tokenVersion: row.token_version ?? 0, createdAt: new Date(row.created_at),
    })) added.accounts++
  }
  const known = new Set((await User.find({}, '_id').lean()).map(user => user._id))

  for (const chat of rows('conversations')) {
    const people = old.prepare('SELECT user_id FROM conversation_participants WHERE conversation_id = ?').all(chat.id).map(row => row.user_id)
    if (people.length !== 2 || !people.every(id => known.has(id))) continue
    const pairKey = [...people].sort().join(':')
    // The chat is saved after its messages, so finding it means that this chat is done.
    if (await Conversation.exists({ $or: [{ _id: chat.id }, { pairKey }] })) continue
    const started = new Date(chat.created_at)
    const members = people.map(userId => ({ userId, deliveredUpTo: started, readUpTo: started }))
    for (const row of old.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at, id').all(chat.id)) {
      const createdAt = new Date(row.created_at)
      const receiver = members.find(member => member.userId !== row.sender_id)
      if (row.delivered_at) receiver.deliveredUpTo = later(receiver.deliveredUpTo, createdAt)
      if (row.read_at) receiver.readUpTo = later(receiver.readUpTo, createdAt)
      // Nobody has it on their device yet, so it waits for both people.
      if (await addNew(Message, { _id: row.id, conversationId: chat.id, senderId: row.sender_id, content: row.content, createdAt, waitingFor: people })) added.messages++
    }
    if (await addNew(Conversation, { _id: chat.id, pairKey, members, status: 'accepted', requestedBy: people[0], createdAt: started })) added.chats++
  }

  for (const row of rows('reports')) {
    if (!known.has(row.reporter_id) || (row.reported_user_id && !known.has(row.reported_user_id))) continue
    if (await addNew(Report, {
      _id: row.id, kind: row.kind, reporterId: row.reporter_id, reportedUserId: row.reported_user_id, reason: row.reason, details: row.details,
      status: row.status, createdAt: new Date(row.created_at), updatedAt: new Date(row.updated_at),
    })) added.reports++
  }

  console.log(`Copied ${added.accounts} accounts, ${added.chats} chats, ${added.messages} messages and ${added.reports} reports.`)
  if (skipped.length) console.log(`Skipped, because the username or email already exists in the new database: ${skipped.map(name => `@${name}`).join(', ')}`)
  if (added.messages) console.log('Each person receives the old messages on the next device they sign in on. Sign in within 30 days.')
  console.log(`The old file is unchanged: ${path}`)
})
