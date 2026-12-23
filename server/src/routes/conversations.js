import { Router } from 'express'
import { authenticate } from '../middleware/auth.js'
import { requestLimiter } from '../middleware/rateLimits.js'
import { acceptChat, closeChat, listConversations, requestChat } from '../services/conversations.js'
import { findSession } from '../services/users.js'
import { asText } from '../utils/validation.js'

const router = Router()
router.use(authenticate)

/** Tells every open device of both people to load their list again. */
const announceChange = (req, otherUserId) => req.app.get('io').to(`user:${req.userId}`).to(`user:${otherUserId}`).emit('conversations:changed')

router.get('/', async (req, res) => {
  res.json({ conversations: await listConversations(req.userId, req.app.get('onlineUsers')) })
})

// Sends a chat request. If the other person already sent one, this accepts it.
router.post('/', requestLimiter, async (req, res) => {
  const otherUserId = asText(req.body.userId)
  if (!otherUserId || otherUserId === req.userId) return res.status(400).json({ error: 'Choose another registered user.' })
  const other = await findSession(otherUserId)
  if (!other || other.suspendedAt) return res.status(404).json({ error: 'User not found.' })
  const status = await requestChat(req.userId, otherUserId)
  if (!status) return res.status(403).json({ error: 'You cannot send this person a request. They can send one to you.' })
  announceChange(req, otherUserId)
  res.status(201).json({ status })
})

router.post('/:id/accept', async (req, res) => {
  const senderId = await acceptChat(req.params.id, req.userId)
  if (!senderId) return res.status(404).json({ error: 'This request is no longer open.' })
  announceChange(req, senderId)
  res.json({ status: 'accepted' })
})

// Declines a request, takes back your own request, or ends a chat.
router.delete('/:id', async (req, res) => {
  const peerId = await closeChat(req.params.id, req.userId)
  if (!peerId) return res.status(404).json({ error: 'This chat or request is no longer open.' })
  announceChange(req, peerId)
  res.json({ status: 'closed' })
})

export default router
