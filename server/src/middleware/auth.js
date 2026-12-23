import jwt from 'jsonwebtoken'
import { jwtSecret } from '../config/env.js'
import { findSession } from '../services/users.js'

export function signToken(user) {
  return jwt.sign({ sub: user.id, ver: user.tokenVersion }, jwtSecret, { expiresIn: '7d' })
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
  const user = await findSession(payload.sub)
  if (!user || user.tokenVersion !== (payload.ver ?? 0)) return expired
  if (user.suspendedAt) return { error: 'This account is suspended.' }
  return { user }
}

export async function authenticate(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return res.status(401).json({ error: 'Authentication required.' })
  const { user, error } = await verifySession(token)
  if (error) return res.status(401).json({ error })
  req.userId = user.id
  req.userRole = user.role
  next()
}

/** Use after authenticate. The role comes from the database, never from the browser or the token. */
export function requireAdmin(req, res, next) {
  if (req.userRole !== 'admin') return res.status(403).json({ error: 'Only an administrator can do this.' })
  next()
}

export async function authenticateSocket(socket, next) {
  let result
  try { result = await verifySession(socket.handshake.auth?.token) }
  catch (error) { return next(error) } // a database fault is not an invalid session
  if (result.error) {
    const error = new Error(result.error)
    // The client signs out only when it sees this code, never for a network problem.
    error.data = { code: 'INVALID_SESSION' }
    return next(error)
  }
  socket.userId = result.user.id
  next()
}
