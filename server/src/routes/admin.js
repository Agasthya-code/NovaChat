import { Router } from 'express'
import { authenticate, requireAdmin } from '../middleware/auth.js'
import { countUsers, listReports, listUsers, setReportStatus, setSuspended } from '../services/admin.js'
import { findSession } from '../services/users.js'
import { asText } from '../utils/validation.js'

const REPORT_STATUSES = ['open', 'resolved', 'dismissed']

const router = Router()
router.use(authenticate, requireAdmin) // guards every route below

const pageNumber = value => Math.min(Math.max(Number.parseInt(value, 10) || 0, 0), 10_000)

router.get('/stats', async (req, res) => {
  res.json({ stats: { ...await countUsers(), online: req.app.get('onlineUsers').size } })
})

router.get('/users', async (req, res) => {
  res.json(await listUsers({ query: asText(req.query.q), suspendedOnly: req.query.status === 'suspended', page: pageNumber(req.query.page) }))
})

router.post('/users/:id/suspend', async (req, res) => {
  const user = await findSession(req.params.id)
  if (!user) return res.status(404).json({ error: 'User not found.' })
  // This also stops an admin from locking themselves out.
  if (user.role === 'admin') return res.status(400).json({ error: 'Administrators cannot be suspended. Remove the admin role with the script first.' })
  await setSuspended(user.id, true)
  // Tokens stop working at once because every request checks the account. Open chats must be closed too.
  req.app.get('io').in(`user:${user.id}`).disconnectSockets(true)
  res.json({ suspended: true })
})

router.post('/users/:id/restore', async (req, res) => {
  if (!(await findSession(req.params.id))) return res.status(404).json({ error: 'User not found.' })
  await setSuspended(req.params.id, false)
  res.json({ suspended: false })
})

router.get('/reports', async (req, res) => {
  const status = req.query.status ?? 'open'
  if (!REPORT_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown report status.' })
  res.json(await listReports({ status, page: pageNumber(req.query.page) }))
})

router.patch('/reports/:id', async (req, res) => {
  const { status } = req.body
  if (!REPORT_STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown report status.' })
  if (!(await setReportStatus(req.params.id, status))) return res.status(404).json({ error: 'Report not found.' })
  res.json({ status })
})

export default router
