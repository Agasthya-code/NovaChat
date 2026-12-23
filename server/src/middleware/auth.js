import jwt from 'jsonwebtoken'
import { jwtSecret } from '../config/env.js'

export function signToken(userId) {
  return jwt.sign({ sub: userId }, jwtSecret, { expiresIn: '7d' })
}

export function authenticate(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return res.status(401).json({ error: 'Authentication required.' })
  try {
    req.userId = jwt.verify(token, jwtSecret).sub
  } catch {
    return res.status(401).json({ error: 'Your session has expired. Please sign in again.' })
  }
  next()
}

export function authenticateSocket(socket, next) {
  try {
    socket.userId = jwt.verify(socket.handshake.auth?.token, jwtSecret).sub
  } catch {
    const error = new Error('Your session has expired. Please sign in again.')
    // The client signs out only when it sees this code, never for a network problem.
    error.data = { code: 'INVALID_SESSION' }
    return next(error)
  }
  next()
}
