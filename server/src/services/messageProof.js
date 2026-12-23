import { createHmac, timingSafeEqual } from 'node:crypto'
import { jwtSecret } from '../config/env.js'

// The server forgets a message after delivery, so later it could not tell a real one from an
// invented one. Each message therefore carries a proof that only this server can make. If someone
// attaches the message to a report, the proof shows whether it was really sent like this.
const key = createHmac('sha256', jwtSecret).update('novachat message proof').digest()

export const proofFor = ({ id, conversationId, senderId, content, createdAt }) =>
  createHmac('sha256', key).update(JSON.stringify([id, conversationId, senderId, new Date(createdAt).toISOString(), content])).digest('base64url')

export function hasValidProof(message) {
  const given = Buffer.from(String(message.proof ?? ''))
  const expected = Buffer.from(proofFor(message))
  return given.length === expected.length && timingSafeEqual(given, expected)
}
