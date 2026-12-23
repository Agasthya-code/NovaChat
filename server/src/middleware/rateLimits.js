import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { clientAddress } from './clientAddress.js'

const MINUTE = 60_000
const addressKey = req => ipKeyGenerator(clientAddress(req))
const shared = { standardHeaders: 'draft-8', legacyHeaders: false }

/** Slows password guessing: 10 wrong passwords per email from one address. */
export const loginLimiter = rateLimit({
  ...shared,
  windowMs: 15 * MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  // The key includes the address, so a stranger cannot lock you out of your own account.
  keyGenerator: req => `${addressKey(req)}|${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254)}`,
  message: { error: 'Too many failed sign-in attempts. Try again in 15 minutes.' },
})

/** Slows one address that tries many different emails. */
export const loginAddressLimiter = rateLimit({
  ...shared,
  windowMs: 15 * MINUTE,
  limit: 50,
  skipSuccessfulRequests: true,
  keyGenerator: addressKey,
  message: { error: 'Too many failed sign-in attempts. Try again in 15 minutes.' },
})

export const registerLimiter = rateLimit({
  ...shared,
  windowMs: 60 * MINUTE,
  limit: 20,
  keyGenerator: addressKey,
  message: { error: 'Too many new accounts from this network. Try again in an hour.' },
})

/** Slows someone who finds an open session and tries to guess its password. Runs after authenticate. */
export const passwordLimiter = rateLimit({
  ...shared,
  windowMs: 15 * MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: req => req.userId,
  message: { error: 'Too many wrong passwords. Try again in 15 minutes.' },
})

/** Stops someone from sending chat requests to everyone. */
export const requestLimiter = rateLimit({
  ...shared,
  windowMs: 60 * MINUTE,
  limit: 30,
  skipFailedRequests: true,
  keyGenerator: req => req.userId,
  message: { error: 'You have sent many chat requests. Try again in an hour.' },
})

/** A broken page can fail again and again, and this route needs no account. */
export const errorLimiter = rateLimit({
  ...shared,
  windowMs: 60 * MINUTE,
  limit: 30,
  keyGenerator: addressKey,
  message: { error: 'Too many error reports.' },
})

export const reportLimiter = rateLimit({
  ...shared,
  windowMs: 60 * MINUTE,
  limit: 10,
  skipFailedRequests: true,
  keyGenerator: req => req.userId,
  message: { error: 'You have sent many reports. Try again in an hour.' },
})
