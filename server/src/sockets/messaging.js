import { isConversationMember } from '../config/database.js'
import { createMessage, findPeerId, listPeerIds, markRead, markWaitingDelivered } from '../services/messages.js'
import { createSpeedLimit } from '../utils/speedLimit.js'
import { hasNullCharacter } from '../utils/text.js'

const maySendMessage = createSpeedLimit({ limit: 10, windowMs: 10_000 })
const maySendSignal = createSpeedLimit({ limit: 100, windowMs: 10_000 }) // typing and read updates

export function installMessaging(io, onlineUsers) {
  // Only people who share a chat with this user learn whether they are online.
  const announcePresence = (userId, online) => {
    for (const peerId of listPeerIds(userId)) io.to(`user:${peerId}`).emit('presence:update', { userId, online })
  }

  io.on('connection', socket => {
    const userId = socket.userId

    // Every event goes through here. The payload and the reply function both come
    // from the browser, so neither can be trusted, and an error in one event must
    // never stop the whole server.
    const on = (event, handler) => socket.on(event, (payload, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {}
      try {
        handler(payload !== null && typeof payload === 'object' ? payload : {}, reply)
      } catch (error) {
        console.error(`[NovaChat] ${event} failed:`, error)
        reply({ error: 'Something went wrong. Please try again.' })
      }
    })

    on('message:send', (payload, reply) => {
      const conversationId = typeof payload.conversationId === 'string' ? payload.conversationId : ''
      const content = typeof payload.content === 'string' ? payload.content.trim() : ''
      if (!conversationId || !content || content.length > 4000) return reply({ error: 'Message must contain 1–4000 characters.' })
      if (hasNullCharacter(content)) return reply({ error: 'The message contains a character that is not allowed.' })
      if (!isConversationMember(conversationId, userId)) return reply({ error: 'Conversation not found.' })
      if (!maySendMessage(userId)) return reply({ error: 'You are sending messages too quickly. Wait a few seconds.' })
      const peerId = findPeerId(conversationId, userId)
      if (!peerId) return reply({ error: 'Conversation recipient not found.' })
      const message = createMessage({ conversationId, senderId: userId, content, delivered: onlineUsers.has(peerId) })
      io.to(`user:${userId}`).to(`user:${peerId}`).emit('message:new', message)
      reply({ message })
    })

    on('message:read', payload => {
      if (typeof payload.conversationId !== 'string' || !maySendSignal(userId)) return
      if (isConversationMember(payload.conversationId, userId)) markRead(io, payload.conversationId, userId)
    })

    on('typing:set', payload => {
      const { conversationId } = payload
      if (typeof conversationId !== 'string' || !maySendSignal(userId) || !isConversationMember(conversationId, userId)) return
      const peerId = findPeerId(conversationId, userId)
      if (peerId) io.to(`user:${peerId}`).emit('typing:update', { conversationId, userId, typing: Boolean(payload.typing) })
    })

    socket.on('disconnect', () => {
      const sockets = onlineUsers.get(userId)
      sockets?.delete(socket.id)
      if (sockets?.size !== 0) return
      onlineUsers.delete(userId)
      try { announcePresence(userId, false) } catch (error) { console.error('[NovaChat] Presence update failed:', error) }
    })

    // One user can have several tabs open, so keep a set of sockets for each user.
    socket.join(`user:${userId}`)
    const firstConnection = !onlineUsers.has(userId)
    onlineUsers.set(userId, (onlineUsers.get(userId) ?? new Set()).add(socket.id))
    try {
      markWaitingDelivered(io, userId)
      if (firstConnection) announcePresence(userId, true)
    } catch (error) { console.error('[NovaChat] Connection setup failed:', error) }
  })
}
