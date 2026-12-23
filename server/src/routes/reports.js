import { Router } from 'express'
import { authenticate } from '../middleware/auth.js'
import { reportLimiter } from '../middleware/rateLimits.js'
import { createReport, hasOpenReport, listOwnReports, USER_REASONS } from '../services/reports.js'
import { findSession } from '../services/users.js'
import { hasNullCharacter } from '../utils/text.js'
import { asText } from '../utils/validation.js'

const router = Router()
router.use(authenticate)

router.get('/mine', async (req, res) => {
  res.json({ reports: await listOwnReports(req.userId) })
})

router.post('/', reportLimiter, async (req, res) => {
  const { kind } = req.body
  const details = asText(req.body.details)
  if (details.length > 1000 || hasNullCharacter(details)) return res.status(400).json({ error: 'Details must be at most 1000 characters.' })

  if (kind === 'bug') {
    if (details.length < 10) return res.status(400).json({ error: 'Describe the problem in at least 10 characters.' })
    await createReport({ kind, reporterId: req.userId, reason: 'bug', details })
  } else if (kind === 'user') {
    const reportedUserId = asText(req.body.userId)
    const { reason } = req.body
    if (!USER_REASONS.includes(reason)) return res.status(400).json({ error: 'Choose a reason for the report.' })
    if (reportedUserId === req.userId) return res.status(400).json({ error: 'You cannot report yourself.' })
    if (!(await findSession(reportedUserId))) return res.status(404).json({ error: 'User not found.' })
    if (await hasOpenReport(req.userId, reportedUserId)) return res.status(409).json({ error: 'You already have an open report about this person.' })
    await createReport({ kind, reporterId: req.userId, reportedUserId, reason, details })
  } else return res.status(400).json({ error: 'Choose what you want to report.' })
  res.status(201).json({ created: true })
})

export default router
