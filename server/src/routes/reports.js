import { Router } from 'express'
import { authenticate } from '../middleware/auth.js'
import { reportLimiter } from '../middleware/rateLimits.js'
import { checkEvidence, createReport, hasOpenReport, listOwnReports, USER_REASONS } from '../services/reports.js'
import { findSession } from '../services/users.js'
import { hasNullCharacter } from '../utils/text.js'
import { asText } from '../utils/validation.js'

const MAX_MESSAGES = 50
const isMessage = (message, senders) => message !== null && typeof message === 'object'
  && ['id', 'conversationId', 'createdAt'].every(name => typeof message[name] === 'string' && message[name].length <= 64)
  && typeof message.content === 'string' && message.content.length >= 1 && message.content.length <= 4000 && !hasNullCharacter(message.content)
  && senders.includes(message.senderId) && !Number.isNaN(Date.parse(message.createdAt))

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
    const messages = req.body.messages ?? []
    if (!Array.isArray(messages) || messages.length > MAX_MESSAGES || !messages.every(message => isMessage(message, [req.userId, reportedUserId]))) {
      return res.status(400).json({ error: `A report can hold at most ${MAX_MESSAGES} messages from this chat.` })
    }
    if (await hasOpenReport(req.userId, reportedUserId)) return res.status(409).json({ error: 'You already have an open report about this person.' })
    await createReport({ kind, reporterId: req.userId, reportedUserId, reason, details, evidence: await checkEvidence(messages, req.userId, reportedUserId) })
  } else return res.status(400).json({ error: 'Choose what you want to report.' })
  res.status(201).json({ created: true })
})

export default router
