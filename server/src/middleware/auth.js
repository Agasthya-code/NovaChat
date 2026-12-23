import jwt from 'jsonwebtoken'
import { jwtSecret } from '../config/env.js'
import { getSettings } from '../services/settings.js'
import { findSession } from '../services/users.js'

export const PAUSED = 'NovaChat is paused for the moment. Please come back later.'

export function signToken(user) {
  return jwt.sign({ sub: user.id, ver: user.tokenVersion }, jwtSecret, { expiresIn: '7d' })
}

const ADMIN_MINUTES = 30

/** Proves that the owner typed the password a moment ago. It works only together with a normal session. */
export function signAdminToken(user) {
  const adminToken = jwt.sign({ sub: user.id, ver: user.tokenVersion, use: 'admin' }, jwtSecret, { expiresIn: `${ADMIN_MINUTES}m` })
  return { adminToken, minutes: ADMIN_MINUTES }
}

/**
 * Checks the token's signature, then the account itself. Each token carries the
 * account's version number. Changing the password raises that number, so every
 * older token stops working at once instead of living on for up to 7 days.
 */
async function verifySession(token) {
  const expired = { error: 'Your session has expired. Please sign in again.' }
  let payload
  try { payload = jwt.verify(token, jwtSecret) } catch { return expired }
  if (payload.use) return expired // an admin token is not a session
  const user = await findSession(payload.sub)
  if (!user || user.tokenVersion !== (payload.ver ?? 0)) return expired
  if (user.suspendedAt) return { error: 'This account is suspended.' }
  // Only the owner can use a paused website, because the owner must be able to start it again.
  if (user.role !== 'owner' && (await getSettings()).paused) return { error: PAUSED, paused: true }
  return { user }
}

export async function authenticate(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return res.status(401).json({ error: 'Authentication required.' })
  const { user, error, paused } = await verifySession(token)
  // 503, not 401: the session is still good, so the client must not sign the person out.
  if (error) return res.status(paused ? 503 : 401).json({ error })
  req.userId = user.id
  req.userRole = user.role
  req.tokenVersion = user.tokenVersion
  next()
}

/** Use after authenticate. The role comes from the database, never from the browser or the token. */
export function requireOwner(req, res, next) {
  if (req.userRole !== 'owner') return res.status(403).json({ error: 'Only the owner of NovaChat can do this.' })
  next()
}

/** Use after requireOwner. 423 means "locked", so the panel knows that it must ask for the password. */
export function requireUnlocked(req, res, next) {
  try {
    const payload = jwt.verify(req.get('x-admin-token') ?? '', jwtSecret)
    if (payload.use === 'admin' && payload.sub === req.userId && payload.ver === req.tokenVersion) return next()
  } catch { /* missing, changed or older than 30 minutes */ }
  res.status(423).json({ error: 'The admin panel is locked. Enter your password again.' })
}

export async function authenticateSocket(socket, next) {
  let result
  try { result = await verifySession(socket.handshake.auth?.token) }
  catch (error) { return next(error) } // a database fault is not an invalid session
  if (result.error) {
    const error = new Error(result.error)
    // The client signs out only when it sees this code, never for a network problem.
    error.data = { code: result.paused ? 'PAUSED' : 'INVALID_SESSION' }
    return next(error)
  }
  socket.userId = result.user.id
  socket.userRole = result.user.role
  next()
}
