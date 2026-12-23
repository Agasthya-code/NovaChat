import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { authenticate, PAUSED, signToken } from '../middleware/auth.js'
import { loginAddressLimiter, loginLimiter, passwordLimiter, registerLimiter } from '../middleware/rateLimits.js'
import { getSettings } from '../services/settings.js'
import { changePassword, createUser, findCredentials, findOwnProfile, findSession, findTaken } from '../services/users.js'
import { asPassword, asText, emailError, nameError, passwordError, usernameError } from '../utils/validation.js'

const router = Router()
const sessionFor = async id => ({ token: signToken(await findSession(id)), user: await findOwnProfile(id) })

// Only these four fields are read. A "role" sent by the browser is ignored:
// the owner is chosen with `npm run make-owner`, never through this route.
router.post('/register', registerLimiter, async (req, res) => {
  const { paused, signupsOpen } = await getSettings()
  if (paused) return res.status(503).json({ error: PAUSED })
  if (!signupsOpen) return res.status(403).json({ error: 'New accounts are closed at the moment. People with an account can still sign in.' })
  const name = asText(req.body.name)
  const username = asText(req.body.username).toLowerCase()
  const email = asText(req.body.email).toLowerCase()
  const password = asPassword(req.body.password)
  const error = nameError(name) || usernameError(username) || emailError(email) || passwordError(password)
  if (error) return res.status(400).json({ error })
  const taken = await findTaken(email, username)
  if (taken) return res.status(409).json({ error: taken === 'email' ? 'That email is already registered. Sign in instead.' : 'That username is already taken.' })
  const id = await createUser({ name, username, email, passwordHash: await bcrypt.hash(password, 12) })
  if (!id) return res.status(409).json({ error: 'That email or username is already registered.' })
  res.status(201).json(await sessionFor(id))
})

router.post('/login', loginAddressLimiter, loginLimiter, async (req, res) => {
  const email = asText(req.body.email).toLowerCase()
  const password = asPassword(req.body.password)
  if (!email || !password) return res.status(400).json({ error: 'Enter your email and password.' })
  const account = await findCredentials('email', email)
  if (!account || !(await bcrypt.compare(password, account.passwordHash))) return res.status(401).json({ error: 'Email or password is incorrect.' })
  // Said only after the right password, so strangers cannot check who is suspended.
  if (account.suspendedAt) return res.status(403).json({ error: 'This account is suspended.' })
  res.json(await sessionFor(account.id))
})

router.get('/me', authenticate, async (req, res) => {
  res.json({ user: await findOwnProfile(req.userId) })
})

router.post('/password', authenticate, passwordLimiter, async (req, res) => {
  const currentPassword = asPassword(req.body.currentPassword)
  const newPassword = asPassword(req.body.newPassword)
  const error = passwordError(newPassword)
  if (error) return res.status(400).json({ error })
  // 400, not 401: the session is fine, so the client must not sign the person out.
  if (!(await bcrypt.compare(currentPassword, (await findCredentials('_id', req.userId)).passwordHash))) return res.status(400).json({ error: 'Your current password is incorrect.' })
  if (newPassword === currentPassword) return res.status(400).json({ error: 'Choose a password you are not using now.' })
  await changePassword(req.userId, await bcrypt.hash(newPassword, 12))
  // This device gets a new token. Then every open connection is closed, and only this device can come back.
  res.on('finish', () => req.app.get('io').in(`user:${req.userId}`).disconnectSockets(true))
  res.json(await sessionFor(req.userId))
})

export default router
