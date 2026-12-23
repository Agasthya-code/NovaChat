import { randomUUID } from 'node:crypto'
import { isDuplicate } from '../config/database.js'
import { Conversation } from '../models/Conversation.js'
import { Message } from '../models/Message.js'
import { PUBLIC_FIELDS, publicUser } from './users.js'

const pairKeyOf = (a, b) => [a, b].sort().join(':')

/** The other person's id, but only in an accepted chat that this user belongs to. */
export async function findPeerId(conversationId, userId) {
  const chat = await Conversation.findOne({ _id: conversationId, 'members.userId': userId, status: 'accepted' }, 'members').lean()
  return chat?.members.find(member => member.userId !== userId)?.userId
}

/** Everyone who has an accepted chat with this user. */
export async function listPeerIds(userId) {
  const chats = await Conversation.find({ 'members.userId': userId, status: 'accepted' }, 'members.userId').lean()
  return chats.map(chat => chat.members.find(member => member.userId !== userId).userId)
}

/** Chats and requests as this user may see them. Online status and bio are for accepted chats only. */
export async function listConversations(userId, onlineUsers) {
  const chats = await Conversation.find({ 'members.userId': userId }).populate('members.userId', PUBLIC_FIELDS).lean()
  return chats.flatMap(chat => {
    const mine = chat.members.find(member => member.userId?._id === userId)
    const peer = chat.members.find(member => member.userId && member.userId._id !== userId)
    if (!mine || !peer) return [] // the other account no longer exists
    const { bio, ...person } = publicUser(peer.userId)
    const accepted = chat.status === 'accepted'
    return [{
      id: chat._id,
      status: chat.status,
      requestedByMe: chat.requestedBy === userId,
      createdAt: chat.createdAt,
      user: accepted ? { ...person, bio, online: onlineUsers.has(person.id) } : person,
      readUpTo: mine.readUpTo,
      peerDeliveredUpTo: peer.deliveredUpTo,
      peerReadUpTo: peer.readUpTo,
    }]
  })
}

/**
 * Sends a chat request. Returns the chat's status afterwards, or null when the
 * other person declined or ended it before, because then only they can ask again.
 */
export async function requestChat(userId, otherUserId) {
  const pairKey = pairKeyOf(userId, otherUserId)
  const now = new Date()
  try {
    await Conversation.create({
      _id: randomUUID(), pairKey, status: 'pending', requestedBy: userId,
      members: [userId, otherUserId].map(id => ({ userId: id, deliveredUpTo: now, readUpTo: now })),
    })
    return 'pending'
  } catch (error) {
    if (!isDuplicate(error)) throw error // a duplicate means that these two already have a chat or a request
  }
  // Each update names the state it expects, so two requests at the same moment cannot mix.
  if ((await Conversation.updateOne({ pairKey, status: 'pending', requestedBy: otherUserId }, { status: 'accepted' })).modifiedCount) return 'accepted'
  if ((await Conversation.updateOne({ pairKey, status: 'closed', closedBy: { $in: [null, userId] } }, { status: 'pending', requestedBy: userId, closedBy: null })).modifiedCount) return 'pending'
  const chat = await Conversation.findOne({ pairKey }, 'status').lean()
  return chat && chat.status !== 'closed' ? chat.status : null
}

/** Only the person who received the request can accept it. Returns the sender's id. */
export async function acceptChat(conversationId, userId) {
  const chat = await Conversation.findOneAndUpdate({ _id: conversationId, 'members.userId': userId, status: 'pending', requestedBy: { $ne: userId } }, { status: 'accepted' }).lean()
  return chat?.requestedBy
}

/** Declines a request, takes back your own, or ends a chat. Returns the other person's id. */
export async function closeChat(conversationId, userId) {
  const mine = { _id: conversationId, 'members.userId': userId }
  const chat = await Conversation.findOneAndUpdate({ ...mine, status: 'pending', requestedBy: userId }, { status: 'closed', closedBy: null }).lean()
    ?? await Conversation.findOneAndUpdate({ ...mine, status: { $in: ['pending', 'accepted'] } }, { status: 'closed', closedBy: userId }).lean()
  if (!chat) return undefined
  await Message.deleteMany({ conversationId })
  return chat.members.find(member => member.userId !== userId).userId
}
