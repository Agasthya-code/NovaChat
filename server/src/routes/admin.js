import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { authenticate, requireOwner, requireUnlocked, signAdminToken } from '../middleware/auth.js'
import { passwordLimiter } from '../middleware/rateLimits.js'
import { announceProfile } from '../services/profileUpdates.js'
import {
  countUsers, databaseSize, deleteAccount, findAccount, listActions, listAreas, listErrors, listReports, listUsers,
  recordAction, setErrorStatus, setReportStatus, setSuspended,
} from '../services/admin.js'
import { getSettings, updateSettings } from '../services/settings.js'
import { usagePerDay } from '../services/usage.js'
import { endSessions, findCredentials, setTemporaryPassword, updateProfile } from '../services/users.js'
import { hasNullCharacter } from '../utils/text.js'
import { asPassword, asText, bioError, nameError, usernameError } from '../utils/validation.js'

const REPORT_STATUSES = ['open', 'resolved', 'dismissed']
const ERROR_STATUSES = ['open', 'fixed']
const PERIODS = ['14', '30']
const USER_FILTERS = ['all', 'suspended']

const router = Router()
router.use(authenticate, requireOwner) // guards every route below

// The panel asks for the password again. An open session on a borrowed or stolen
// device is therefore not enough to control the website.
router.post('/unlock', passwordLimiter, async (req, res) => {
  const { passwordHash } = await findCredentials('_id', req.userId)
  if (!(await bcrypt.compare(asPassword(req.body.password), passwordHash))) {
    await recordAction('unlock-failed')
    // 400, not 401: the session is fine, so the client must not sign the person out.
    return res.status(400).json({ error: 'That password is incorrect.' })
  }
  await recordAction('unlock')
  res.json(signAdminToken({ id: req.userId, tokenVersion: req.tokenVersion }))
})

router.use(requireUnlocked) // everything below also needs the unlocked panel

const pageNumber = value => Math.min(Math.max(Number.parseInt(value, 10) || 0, 0), 10_000)

/** Closes every open connection of an account. Its tokens are checked on each request anyway. */
const disconnect = (req, userId) => req.app.get('io').in(`user:${userId}`).disconnectSockets(true)

/** Finds the account that a route is about. The owner's own account cannot be changed from here. */
router.param('userId', async (req, res, next, id) => {
  const account = await findAccount(id)
  if (!account) return res.status(404).json({ error: 'User not found.' })
  if (req.method !== 'GET' && account.role === 'owner') return res.status(400).json({ error: 'This is the owner account. Change it under "Your account" in the chat.' })
  req.account = account
  next()
})

router.get('/overview', async (req, res) => {
  const period = req.query.days ?? '14'
  if (!PERIODS.includes(period)) return res.status(400).json({ error: 'Unknown period.' })
  const [counts, days, areas, databaseBytes] = await Promise.all([countUsers(), usagePerDay(Number(period)), listAreas(), databaseSize()])
  res.json({
    stats: { ...counts, online: req.app.get('onlineUsers').size },
    days,
    areas,
    server: { databaseBytes, startedAt: new Date(Date.now() - process.uptime() * 1000) },
  })
})

router.get('/users', async (req, res) => {
  const status = req.query.status ?? 'all'
  if (!USER_FILTERS.includes(status)) return res.status(400).json({ error: 'Unknown filter.' })
  res.json(await listUsers({ query: asText(req.query.q), suspendedOnly: status === 'suspended', page: pageNumber(req.query.page) }))
})

router.get('/users/:userId', (req, res) => {
  res.json({ user: { ...req.account, online: req.app.get('onlineUsers').has(req.account.id) } })
})

router.patch('/users/:userId', async (req, res) => {
  const { account } = req
  const name = asText(req.body.name)
  const username = asText(req.body.username).toLowerCase()
  const bio = asText(req.body.bio)
  const error = nameError(name) || usernameError(username) || bioError(bio)
  if (error) return res.status(400).json({ error })
  if (!(await updateProfile(account.id, { name, username, bio }))) return res.status(409).json({ error: 'That username is already taken.' })
  await recordAction('edit-profile', account.username, username === account.username ? '' : `Now @${username}`)
  await announceProfile(req.app.get('io'), account.id)
  res.json({ user: await findAccount(account.id) })
})

router.post('/users/:userId/suspend', async (req, res) => {
  await setSuspended(req.account.id, true)
  disconnect(req, req.account.id)
  await recordAction('suspend', req.account.username)
  res.json({ suspended: true })
})

router.post('/users/:userId/restore', async (req, res) => {
  await setSuspended(req.account.id, false)
  await recordAction('restore', req.account.username)
  res.json({ suspended: false })
})

router.post('/users/:userId/sign-out', async (req, res) => {
  await endSessions(req.account.id)
  disconnect(req, req.account.id)
  await recordAction('sign-out', req.account.username)
  res.json({ signedOut: true })
})

// The answer is the only place where this password ever appears.
router.post('/users/:userId/temporary-password', async (req, res) => {
  const password = await setTemporaryPassword(req.account.id)
  disconnect(req, req.account.id)
  await recordAction('temporary-password', req.account.username)
  res.set('Cache-Control', 'no-store').json({ password })
})

router.delete('/users/:userId', async (req, res) => {
  const { account } = req
  // The browser asks for the username too, but only this check can be trusted.
  if (asText(req.body.username).toLowerCase() !== account.username) return res.status(400).json({ error: 'Type the exact username to delete this account.' })
  const peerIds = await deleteAccount(account.id)
  disconnect(req, account.id)
  await recordAction('delete', account.username)
  for (const peerId of peerIds) req.app.get('io').to(`user:${peerId}`).emit('conversations:changed')
  res.json({ deleted: true })
})

router.get('/reports', async (req, res) => {
  const status = req.query.status ?? 'open'
  if (!REPORT_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown report status.' })
  res.json(await listReports({ status, page: pageNumber(req.query.page) }))
})

router.patch('/reports/:id', async (req, res) => {
  const { status } = req.body
  if (!REPORT_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown report status.' })
  const report = await setReportStatus(req.params.id, status)
  if (!report) return res.status(404).json({ error: 'Report not found.' })
  await recordAction('report', report.reportedUsername, `${report.kind === 'bug' ? 'Bug report' : 'User report'} set to ${status}`)
  res.json({ status })
})

router.get('/errors', async (req, res) => {
  const status = req.query.status ?? 'open'
  if (!ERROR_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown error status.' })
  res.json(await listErrors({ status, page: pageNumber(req.query.page) }))
})

router.patch('/errors/:id', async (req, res) => {
  const { status } = req.body
  if (!ERROR_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown error status.' })
  const message = await setErrorStatus(req.params.id, status)
  if (!message) return res.status(404).json({ error: 'Error not found.' })
  await recordAction(status === 'fixed' ? 'error-fixed' : 'error-reopened', '', message)
  res.json({ status })
})

router.patch('/settings', async (req, res) => {
  const { signupsOpen, paused, announcement } = req.body
  const changes = {}
  for (const [name, value] of Object.entries({ signupsOpen, paused })) {
    if (value === undefined) continue
    if (typeof value !== 'boolean') return res.status(400).json({ error: 'A switch can only be on or off.' })
    changes[name] = value
  }
  if (announcement !== undefined) {
    const text = asText(announcement)
    if (typeof announcement !== 'string' || text.length > 200 || hasNullCharacter(text)) return res.status(400).json({ error: 'The announcement can have at most 200 characters.' })
    changes.announcement = text
  }
  const before = await getSettings()
  const changed = Object.keys(changes).filter(name => changes[name] !== before[name])
  if (!changed.length) return res.json({ site: before })
  const site = await updateSettings(changes)
  for (const name of changed) {
    if (name === 'signupsOpen') await recordAction(site.signupsOpen ? 'open-signups' : 'close-signups')
    else if (name === 'paused') await recordAction(site.paused ? 'pause' : 'resume')
    else await recordAction('announcement', '', site.announcement || 'Removed')
  }
  const io = req.app.get('io')
  io.emit('site:changed', site)
  if (site.paused) for (const socket of io.sockets.sockets.values()) if (socket.userRole !== 'owner') socket.disconnect(true)
  res.json({ site })
})

router.get('/activity', async (req, res) => {
  res.json(await listActions(pageNumber(req.query.page)))
})

export default router
