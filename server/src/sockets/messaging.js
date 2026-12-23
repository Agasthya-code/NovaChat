import { findPeerId, listPeerIds } from '../services/conversations.js'
import { confirmReceived, createMessage, markRead, nextTimestamp } from '../services/messages.js'
import { reportServerError } from '../services/errors.js'
import { forgetBeat, recordActivity, recordSentMessage } from '../services/usage.js'
import { createSpeedLimit } from '../utils/speedLimit.js'
import { hasNullCharacter } from '../utils/text.js'

const maySendMessage = createSpeedLimit({ limit: 10, windowMs: 10_000 })
const maySendSignal = createSpeedLimit({ limit: 100, windowMs: 10_000 }) // typing, received and read updates
const isUuid = value => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)

export function installMessaging(io, onlineUsers) {
  // Only people who share a chat with this user learn whether they are online.
  const announcePresence = async (userId, online) => {
    for (const peerId of await listPeerIds(userId)) io.to(`user:${peerId}`).emit('presence:update', { userId, online })
  }

  io.on('connection', socket => {
    const userId = socket.userId

    // Every event goes through here. The payload and the reply function both come
    // from the browser, so neither can be trusted, and an error in one event must
    // never stop the whole server.
    const on = (event, handler) => socket.on(event, async (payload, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {}
      try {
        await handler(payload !== null && typeof payload === 'object' ? payload : {}, reply)
      } catch (error) {
        reportServerError(event, error)
        reply({ error: 'Something went wrong. Please try again.' })
      }
    })

    on('message:send', async (payload, reply) => {
      const { id, conversationId } = payload
      const content = typeof payload.content === 'string' ? payload.content.trim() : ''
      if (!isUuid(id) || typeof conversationId !== 'string' || !content || content.length > 4000) return reply({ error: 'Message must contain 1–4000 characters.' })
      if (hasNullCharacter(content)) return reply({ error: 'The message contains a character that is not allowed.' })
      if (!maySendMessage(userId)) return reply({ error: 'You are sending messages too quickly. Wait a few seconds.' })
      const createdAt = nextTimestamp() // before the first await, so messages keep the order they were sent in
      const peerId = await findPeerId(conversationId, userId)
      if (!peerId) return reply({ error: 'You can only write in an accepted chat.' })
      const result = await createMessage({ id, conversationId, senderId: userId, peerId, content, createdAt })
      if (result.message) io.to(`user:${userId}`).to(`user:${peerId}`).emit('message:new', result.message)
      reply(result)
      if (result.message && !result.repeated) await recordSentMessage(userId)
    })

    // This device has saved the messages. The server deletes its copies and the sender sees two ticks.
    on('message:received', async (payload, reply) => {
      const ids = Array.isArray(payload.ids) ? payload.ids.slice(0, 100).filter(isUuid) : []
      if (!ids.length || !maySendSignal(userId)) return reply({ error: 'Nothing was confirmed.' })
      for (const { conversationId, senderId, at } of await confirmReceived(userId, ids)) {
        io.to(`user:${senderId}`).emit('message:status', { conversationId, userId, deliveredUpTo: at })
      }
      reply({ confirmed: true })
    })

    on('message:read', async payload => {
      const { conversationId } = payload
      const time = typeof payload.upTo === 'string' ? Date.parse(payload.upTo) : NaN
      if (typeof conversationId !== 'string' || Number.isNaN(time) || !maySendSignal(userId)) return
      const upTo = new Date(Math.min(time, Date.now() + 1000))
      const peerId = await findPeerId(conversationId, userId)
      if (!peerId || !(await markRead(conversationId, userId, upTo))) return
      // Your own other devices hear it too, so their unread number goes away.
      io.to(`user:${userId}`).to(`user:${peerId}`).emit('message:status', { conversationId, userId, readUpTo: upTo })
    })

    on('typing:set', async payload => {
      const { conversationId } = payload
      if (typeof conversationId !== 'string' || !maySendSignal(userId)) return
      const peerId = await findPeerId(conversationId, userId)
      if (peerId) io.to(`user:${peerId}`).emit('typing:update', { conversationId, userId, typing: Boolean(payload.typing) })
    })

    // The open app says about once a minute that someone is looking at it, and how much chat history it keeps.
    on('app:active', async payload => {
      const amount = value => Number.isSafeInteger(value) && value >= 0 ? Math.min(value, 1e12) : 0
      if (maySendSignal(userId)) await recordActivity(userId, { chatBytes: amount(payload.chatBytes), chatMessages: amount(payload.chatMessages) })
    })

    const logPresenceError = error => reportServerError('presence', error)

    socket.on('disconnect', reason => {
      const sockets = onlineUsers.get(userId)
      sockets?.delete(socket.id)
      if (sockets?.size !== 0) return
      onlineUsers.delete(userId)
      forgetBeat(userId)
      if (reason !== 'server shutting down') announcePresence(userId, false).catch(logPresenceError)
    })

    // One user can have several tabs open, so keep a set of sockets for each user.
    socket.join(`user:${userId}`)
    const firstConnection = !onlineUsers.has(userId)
    onlineUsers.set(userId, (onlineUsers.get(userId) ?? new Set()).add(socket.id))
    if (firstConnection) announcePresence(userId, true).catch(logPresenceError)
  })
}
