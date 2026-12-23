// Admins look after accounts and reports. They must never see private messages,
// so nothing in this file may read the messages or conversations collections.
import { Report } from '../models/Report.js'
import { User } from '../models/User.js'
import { contains } from './users.js'

export const PAGE_SIZE = 25

// One extra document is read. If it exists, there is another page.
const page = (query, number) => query.skip(number * PAGE_SIZE).limit(PAGE_SIZE + 1).lean()

export async function countUsers() {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  const [total, suspended, newThisWeek, openReports] = await Promise.all([
    User.countDocuments(), User.countDocuments({ suspendedAt: { $ne: null } }),
    User.countDocuments({ createdAt: { $gte: weekAgo } }), Report.countDocuments({ status: 'open' }),
  ])
  return { total, suspended, newThisWeek, openReports }
}

export async function listUsers({ query, suspendedOnly, page: number }) {
  const match = contains(query)
  const filter = { $or: [{ username: match }, { name: match }], ...(suspendedOnly ? { suspendedAt: { $ne: null } } : {}) }
  const users = await page(User.find(filter, 'name username avatar role createdAt suspendedAt').sort({ createdAt: -1, _id: 1 }), number)
  return { users: users.slice(0, PAGE_SIZE).map(({ _id, ...user }) => ({ id: _id, ...user })), hasMore: users.length > PAGE_SIZE }
}

export async function setSuspended(id, suspended) {
  await User.updateOne({ _id: id }, { suspendedAt: suspended ? new Date() : null })
}

export async function listReports({ status, page: number }) {
  const reports = await page(Report.find({ status }).sort({ createdAt: -1, _id: 1 })
    .populate('reporterId', 'username').populate('reportedUserId', 'name username role suspendedAt'), number)
  return {
    reports: reports.slice(0, PAGE_SIZE).map(({ _id, kind, reason, details, createdAt, reporterId: reporter, reportedUserId: person }) => ({
      id: _id, kind, reason, details, status, createdAt, reporterUsername: reporter?.username ?? 'unknown',
      reportedUser: person ? { id: person._id, name: person.name, username: person.username, role: person.role, suspendedAt: person.suspendedAt } : null,
    })),
    hasMore: reports.length > PAGE_SIZE,
  }
}

export async function setReportStatus(id, status) {
  return (await Report.updateOne({ _id: id }, { status })).matchedCount > 0
}
