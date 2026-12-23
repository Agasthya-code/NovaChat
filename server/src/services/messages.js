import { isDuplicate } from '../config/database.js'
import { Conversation } from '../models/Conversation.js'
import { Message } from '../models/Message.js'
import { proofFor } from './messageProof.js'

/** Stops one person from filling the database while the other is away. */
const MAX_WAITING = 500
const PAGE_SIZE = 100

// Two messages can arrive in the same millisecond. Giving each a later time than
// the one before keeps them in the order they were sent.
let lastTime = 0
export function nextTimestamp() {
  lastTime = Math.max(Date.now(), lastTime + 1)
  return new Date(lastTime)
}

function toClient({ _id, conversationId, senderId, content, createdAt }) {
  const message = { id: _id, conversationId, senderId, content, createdAt }
  return { ...message, proof: proofFor(message) }
}

/**
 * Keeps a message until the other person's device has it. The id comes from the
 * sender's device, so sending the same message again cannot create a second one.
 */
export async function createMessage({ id, conversationId, senderId, peerId, content, createdAt }) {
  if (await Message.countDocuments({ waitingFor: peerId, conversationId }, { limit: MAX_WAITING }) >= MAX_WAITING) {
    return { error: 'Too many messages are waiting for this person. Try again after they come online.' }
  }
  try {
    const message = await Message.create({ _id: id, conversationId, senderId, content, createdAt, waitingFor: [peerId] })
    return { message: toClient(message) }
  } catch (error) {
    if (!isDuplicate(error)) throw error
    const existing = await Message.findOne({ _id: id, conversationId, senderId }).lean()
    return existing ? { message: toClient(existing), repeated: true } : { error: 'The message was not sent. Try again.' }
  }
}

/** The oldest messages that have not reached this user's device yet. */
export async function listWaiting(userId) {
  const messages = await Message.find({ waitingFor: userId }).sort({ createdAt: 1, _id: 1 }).limit(PAGE_SIZE + 1).lean()
  return { messages: messages.slice(0, PAGE_SIZE).map(toClient), hasMore: messages.length > PAGE_SIZE }
}

/** Raises one of a member's two times. Returns false when it was already that late. */
async function raise(conversationId, userId, field, time) {
  const { modifiedCount } = await Conversation.updateOne(
    { _id: conversationId, members: { $elemMatch: { userId, [field]: { $lt: time } } } },
    { $set: { [`members.$.${field}`]: time } },
  )
  return modifiedCount > 0
}

/**
 * The user's device has saved these messages, so the server's copies are deleted.
 * Returns the ticks to send: one for each chat with messages from the other person.
 */
export async function confirmReceived(userId, ids) {
  const messages = await Message.find({ _id: { $in: ids }, waitingFor: userId }, 'conversationId senderId createdAt').lean()
  if (!messages.length) return []
  const found = messages.map(message => message._id)
  const latest = new Map()
  for (const { conversationId, senderId, createdAt } of messages) {
    if (senderId !== userId && !(latest.get(conversationId)?.at > createdAt)) latest.set(conversationId, { senderId, at: createdAt })
  }
  const ticks = []
  for (const [conversationId, { senderId, at }] of latest) {
    if (await raise(conversationId, userId, 'deliveredUpTo', at)) ticks.push({ conversationId, senderId, at })
  }
  // Imported messages wait for both people. Others are deleted at once.
  const { deletedCount } = await Message.deleteMany({ _id: { $in: found }, waitingFor: [userId] })
  if (deletedCount < found.length) {
    await Message.updateMany({ _id: { $in: found } }, { $pull: { waitingFor: userId } })
    await Message.deleteMany({ _id: { $in: found }, waitingFor: { $size: 0 } })
  }
  return ticks
}

/** Marks everything up to a time as read. */
export const markRead = (conversationId, userId, upTo) => raise(conversationId, userId, 'readUpTo', upTo)
