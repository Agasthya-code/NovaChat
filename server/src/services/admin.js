// The owner looks after accounts, reports, errors and settings, and must never see private
// messages. So nothing in this file may return a message, or who chats with whom. The one
// exception is evidence: the messages that a reporter allowed to be seen.
// MongoDB itself adds up the size of waiting messages. Only the total comes back.
import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { AdminAction } from '../models/AdminAction.js'
import { Conversation } from '../models/Conversation.js'
import { Message } from '../models/Message.js'
import { ErrorGroup } from '../models/ErrorGroup.js'
import { Report } from '../models/Report.js'
import { ReportEvidence } from '../models/ReportEvidence.js'
import { Usage } from '../models/Usage.js'
import { User } from '../models/User.js'
import { secondsThisWeek } from './usage.js'
import { contains } from './users.js'

export const PAGE_SIZE = 25
const DAY = 24 * 60 * 60 * 1000

// One extra document is read. If it exists, there is another page.
const page = (query, number) => query.skip(number * PAGE_SIZE).limit(PAGE_SIZE + 1).lean()

export async function countUsers() {
  const [total, suspended, newThisWeek, openReports, openErrors] = await Promise.all([
    User.countDocuments(), User.countDocuments({ suspendedAt: { $ne: null } }),
    User.countDocuments({ createdAt: { $gte: new Date(Date.now() - 7 * DAY) } }), Report.countDocuments({ status: 'open' }),
    ErrorGroup.countDocuments({ status: 'open' }),
  ])
  return { total, suspended, newThisWeek, openReports, openErrors }
}

/** Bytes used by NovaChat's data and indexes, or null when the database does not tell. */
export async function databaseSize() {
  try {
    const { dataSize, indexSize } = await mongoose.connection.db.stats()
    return dataSize + indexSize
  } catch { return null }
}

export async function listUsers({ query, suspendedOnly, page: number }) {
  const match = contains(query)
  // An email must match completely. It is for finding someone who forgot their username, not for browsing.
  const filter = { $or: [{ username: match }, { name: match }, { email: query.toLowerCase() }], ...(suspendedOnly ? { suspendedAt: { $ne: null } } : {}) }
  const users = await page(User.find(filter, 'name username avatar role createdAt suspendedAt lastSeenAt activeSeconds').sort({ createdAt: -1, _id: 1 }), number)
  return { users: users.slice(0, PAGE_SIZE).map(({ _id, ...user }) => ({ id: _id, ...user })), hasMore: users.length > PAGE_SIZE }
}

/** What the server itself stores for one person, in bytes. */
async function storageOf(id) {
  const sizeOf = [{ $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: { $bsonSize: '$$ROOT' } } } }]
  const [[account], [waiting]] = await Promise.all([
    User.aggregate([{ $match: { _id: id } }, ...sizeOf]),
    Message.aggregate([{ $match: { senderId: id } }, ...sizeOf]),
  ])
  return { accountBytes: account?.bytes ?? 0, waitingMessages: waiting?.count ?? 0, waitingBytes: waiting?.bytes ?? 0 }
}

/** One account in full, without the password hash. */
export async function findAccount(id) {
  const user = await User.findById(id, 'name username email avatar bio role createdAt suspendedAt lastSeenAt activeSeconds messagesSent device location').lean()
  if (!user) return null
  const { _id, ...account } = user
  const [reportsAbout, reportsSent, weekSeconds, storage] = await Promise.all([
    Report.countDocuments({ reportedUserId: id }), Report.countDocuments({ reporterId: id }), secondsThisWeek(id), storageOf(id),
  ])
  return { id: _id, ...account, reportsAbout, reportsSent, weekSeconds, storage }
}

export async function setSuspended(id, suspended) {
  await User.updateOne({ _id: id }, { suspendedAt: suspended ? new Date() : null })
}

/**
 * Deletes an account, its chats and its undelivered messages. Reports stay, so a problem
 * is not forgotten. Returns the ids of the people whose chat list has changed.
 */
export async function deleteAccount(id) {
  await User.deleteOne({ _id: id }) // first, so its sessions end before the rest goes
  const chats = await Conversation.find({ 'members.userId': id }, 'members.userId').lean()
  const chatIds = chats.map(chat => chat._id)
  await Conversation.deleteMany({ _id: { $in: chatIds } })
  await Message.deleteMany({ conversationId: { $in: chatIds } })
  await Usage.deleteMany({ userId: id })
  return chats.flatMap(chat => chat.members.map(member => member.userId)).filter(userId => userId !== id)
}

export async function listReports({ status, page: number }) {
  const reports = await page(Report.find({ status }).sort({ createdAt: -1, _id: 1 })
    .populate('reporterId', 'username').populate('reportedUserId', 'name username role suspendedAt'), number)
  const evidence = await ReportEvidence.find({ _id: { $in: reports.map(report => report._id) } }, 'messages').lean()
  const evidenceOf = new Map(evidence.map(item => [item._id, item.messages]))
  return {
    reports: reports.slice(0, PAGE_SIZE).map(({ _id, kind, reason, details, createdAt, reporterId: reporter, reportedUserId: person }) => ({
      id: _id, kind, reason, details, status, createdAt, reporterUsername: reporter?.username ?? null, evidence: evidenceOf.get(_id) ?? [],
      reportedUser: person ? { id: person._id, name: person.name, username: person.username, role: person.role, suspendedAt: person.suspendedAt } : null,
    })),
    hasMore: reports.length > PAGE_SIZE,
  }
}

/** Returns what the activity log needs, or null when the report does not exist. */
export async function setReportStatus(id, status) {
  const report = await Report.findOneAndUpdate({ _id: id }, { status }).populate('reportedUserId', 'username').lean()
  return report && { kind: report.kind, reportedUsername: report.reportedUserId?.username ?? '' }
}

export async function recordAction(action, target = '', detail = '') {
  await AdminAction.create({ _id: randomUUID(), action, target, detail })
}

export async function listActions(number) {
  const actions = await page(AdminAction.find().sort({ createdAt: -1, _id: 1 }), number)
  return { actions: actions.slice(0, PAGE_SIZE).map(({ _id, ...action }) => ({ id: _id, ...action })), hasMore: actions.length > PAGE_SIZE }
}

export async function listErrors({ status, page: number }) {
  const errors = await page(ErrorGroup.find({ status }).sort({ lastSeenAt: -1, _id: 1 }), number)
  return { errors: errors.slice(0, PAGE_SIZE).map(({ _id, ...error }) => ({ id: _id, ...error })), hasMore: errors.length > PAGE_SIZE }
}

/** Returns the error's text for the activity log, or null when it does not exist. */
export async function setErrorStatus(id, status) {
  const error = await ErrorGroup.findOneAndUpdate({ _id: id }, { status, cameBack: false }).lean()
  return error && error.message
}

/** Where people who share their location are, as areas with a count. Names are not part of it. */
export async function listAreas() {
  const areas = await User.aggregate([
    { $match: { location: { $ne: null } } },
    { $group: { _id: { latitude: '$location.latitude', longitude: '$location.longitude' }, people: { $sum: 1 } } },
    { $sort: { people: -1, _id: 1 } },
    { $limit: 50 },
  ])
  return areas.map(({ _id, people }) => ({ ..._id, people }))
}
