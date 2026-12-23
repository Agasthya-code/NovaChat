import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { db } from '../config/database.js'
import { authenticate, signToken } from '../middleware/auth.js'
import { loginAddressLimiter, loginLimiter, passwordLimiter, registerLimiter } from '../middleware/rateLimits.js'
import { changePassword, createUser, findCredentials, findOwnProfile, findSession } from '../services/users.js'
import { asText, emailError, nameError, passwordError, usernameError } from '../utils/validation.js'

const router = Router()
const sessionFor = id => ({ token: signToken(findSession(id)), user: findOwnProfile(id) })
const asPassword = value => typeof value === 'string' ? value : '' // spaces are allowed, so no trim

// Only these four fields are read. A "role" sent by the browser is ignored:
// administrators are made with `npm run make-admin` on the server.
router.post('/register', registerLimiter, async (req, res) => {
  const name = asText(req.body.name)
  const username = asText(req.body.username).toLowerCase()
  const email = asText(req.body.email).toLowerCase()
  const password = asPassword(req.body.password)
  const error = nameError(name) || usernameError(username) || emailError(email) || passwordError(password)
  if (error) return res.status(400).json({ error })
  const existing = db.prepare('SELECT email, username FROM users WHERE email = ? COLLATE NOCASE OR username = ? COLLATE NOCASE').get(email, username)
  if (existing) return res.status(409).json({ error: existing.email.toLowerCase() === email ? 'That email is already registered.' : 'That username is already taken.' })
  const id = createUser({ name, username, email, passwordHash: await bcrypt.hash(password, 12) })
  if (!id) return res.status(409).json({ error: 'That email or username is already registered.' })
  res.status(201).json(sessionFor(id))
})

router.post('/login', loginAddressLimiter, loginLimiter, async (req, res) => {
  const email = asText(req.body.email).toLowerCase()
  const password = asPassword(req.body.password)
  if (!email || !password) return res.status(400).json({ error: 'Enter your email and password.' })
  const account = findCredentials('email', email)
  if (!account || !(await bcrypt.compare(password, account.passwordHash))) return res.status(401).json({ error: 'Email or password is incorrect.' })
  // Said only after the right password, so strangers cannot check who is suspended.
  if (account.suspendedAt) return res.status(403).json({ error: 'This account is suspended.' })
  res.json(sessionFor(account.id))
})

router.get('/me', authenticate, (req, res) => {
  res.json({ user: findOwnProfile(req.userId) })
})

router.post('/password', authenticate, passwordLimiter, async (req, res) => {
  const currentPassword = asPassword(req.body.currentPassword)
  const newPassword = asPassword(req.body.newPassword)
  const error = passwordError(newPassword)
  if (error) return res.status(400).json({ error })
  // 400, not 401: the session is fine, so the client must not sign the person out.
  if (!(await bcrypt.compare(currentPassword, findCredentials('id', req.userId).passwordHash))) return res.status(400).json({ error: 'Your current password is incorrect.' })
  if (newPassword === currentPassword) return res.status(400).json({ error: 'Choose a password you are not using now.' })
  changePassword(req.userId, await bcrypt.hash(newPassword, 12))
  // This device gets a new token. Then every open connection is closed, and only this device can come back.
  res.on('finish', () => req.app.get('io').in(`user:${req.userId}`).disconnectSockets(true))
  res.json(sessionFor(req.userId))
})

export default router
