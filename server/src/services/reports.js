import { randomUUID } from 'node:crypto'
import { Conversation } from '../models/Conversation.js'
import { Report } from '../models/Report.js'
import { ReportEvidence } from '../models/ReportEvidence.js'
import { hasValidProof } from './messageProof.js'

export const USER_REASONS = ['spam', 'harassment', 'impersonation', 'other']

export async function hasOpenReport(reporterId, reportedUserId) {
  return Boolean(await Report.exists({ reporterId, reportedUserId, status: 'open' }))
}

export async function createReport({ kind, reporterId, reportedUserId = null, reason, details, evidence = [] }) {
  const _id = randomUUID()
  if (evidence.length) await ReportEvidence.create({ _id, messages: evidence })
  await Report.create({ _id, kind, reporterId, reportedUserId, reason, details })
}

/**
 * Turns the messages that the reporter picked into evidence. Each one is checked against its
 * proof, because a changed or invented message must not get someone suspended.
 */
export async function checkEvidence(messages, reporterId, reportedUserId) {
  const ids = [...new Set(messages.map(message => message.conversationId))]
  const shared = await Conversation.find({ _id: { $in: ids }, 'members.userId': { $all: [reporterId, reportedUserId] } }, '_id').lean()
  const sharedIds = new Set(shared.map(chat => chat._id))
  return messages.map(message => ({
    fromReporter: message.senderId === reporterId,
    content: message.content,
    createdAt: new Date(message.createdAt),
    verified: sharedIds.has(message.conversationId) && hasValidProof(message),
  })).sort((a, b) => a.createdAt - b.createdAt)
}

export async function listOwnReports(reporterId) {
  const reports = await Report.find({ reporterId }).sort({ createdAt: -1 }).limit(50).populate('reportedUserId', 'username').lean()
  return reports.map(({ _id, kind, reason, details, status, createdAt, reportedUserId: person }) =>
    ({ id: _id, kind, reason, details, status, createdAt, reportedUsername: person?.username ?? null }))
}
