import { Router } from 'express'
import { db } from '../config/database.js'
import { authenticate } from '../middleware/auth.js'
import { listPeerIds } from '../services/messages.js'
import { countActivity, findOwnProfile, updateProfile } from '../services/users.js'
import { asText, bioError, nameError, usernameError } from '../utils/validation.js'

const router = Router()
router.use(authenticate)

router.get('/search', (req, res) => {
  const query = asText(req.query.q)
  if (query.length < 2) return res.json({ users: [] })
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`
  const users = db.prepare(`SELECT id, name, username, avatar FROM users WHERE id != ? AND suspended_at IS NULL
    AND (username LIKE ? ESCAPE '\\' COLLATE NOCASE OR name LIKE ? ESCAPE '\\' COLLATE NOCASE) ORDER BY username LIMIT 20`).all(req.userId, like, like)
  // Strangers get no online status at all, only people who already share a chat.
  const peers = new Set(listPeerIds(req.userId))
  const online = req.app.get('onlineUsers')
  res.json({ users: users.map(user => peers.has(user.id) ? { ...user, online: online.has(user.id) } : user) })
})

// "me" always means the signed-in user from the token. No route here accepts
// another person's id, so nobody can edit someone else's profile.
router.patch('/me', (req, res) => {
  const name = asText(req.body.name)
  const username = asText(req.body.username).toLowerCase()
  const bio = asText(req.body.bio)
  const error = nameError(name) || usernameError(username) || bioError(bio)
  if (error) return res.status(400).json({ error })
  if (!updateProfile(req.userId, { name, username, bio })) return res.status(409).json({ error: 'That username is already taken.' })
  const user = findOwnProfile(req.userId)
  const { id, avatar } = user
  for (const peerId of listPeerIds(id)) req.app.get('io').to(`user:${peerId}`).emit('user:updated', { id, name, username, avatar, bio })
  res.json({ user })
})

router.get('/me/stats', (req, res) => {
  res.json({ stats: countActivity(req.userId) })
})

export default router
