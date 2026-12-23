import { isIP } from 'node:net'

const header = process.env.CLIENT_IP_HEADER?.trim().toLowerCase()

/**
 * The visitor's address, used by the sign-in limits. Behind a hosting service every request comes
 * from the service itself, so CLIENT_IP_HEADER names the header that holds the real address.
 * Set it only when the service always writes that header itself. Otherwise a visitor could fake it.
 */
export function clientAddress(req) {
  const value = header ? req.get(header)?.trim() : ''
  return value && isIP(value) ? value : req.ip
}
