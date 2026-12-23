import { randomUUID } from 'node:crypto'
import { Report } from '../models/Report.js'

export const USER_REASONS = ['spam', 'harassment', 'impersonation', 'other']

export async function hasOpenReport(reporterId, reportedUserId) {
  return Boolean(await Report.exists({ reporterId, reportedUserId, status: 'open' }))
}

export async function createReport({ kind, reporterId, reportedUserId = null, reason, details }) {
  await Report.create({ _id: randomUUID(), kind, reporterId, reportedUserId, reason, details })
}

export async function listOwnReports(reporterId) {
  const reports = await Report.find({ reporterId }).sort({ createdAt: -1 }).limit(50).populate('reportedUserId', 'username').lean()
  return reports.map(({ _id, kind, reason, details, status, createdAt, reportedUserId: person }) =>
    ({ id: _id, kind, reason, details, status, createdAt, reportedUsername: person?.username ?? null }))
}
