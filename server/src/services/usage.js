import { Usage } from '../models/Usage.js'
import { User } from '../models/User.js'

/** Days begin at midnight here. Set REPORT_TIME_ZONE to change it. */
const TIME_ZONE = process.env.REPORT_TIME_ZONE?.trim() || 'Asia/Kolkata'
const DAY = 24 * 60 * 60 * 1000
const LONGEST_GAP = 90_000
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
export const dayOf = time => dayFormat.format(time)

const lastBeat = new Map()

const addUsage = (userId, amounts) => {
  const day = dayOf(Date.now())
  return Usage.updateOne({ _id: `${day}:${userId}` }, { $inc: amounts, $setOnInsert: { userId, day } }, { upsert: true, setDefaultsOnInsert: true })
}

/**
 * An open, visible app calls this about once a minute. The time since the last call is added,
 * measured by the server, so a browser cannot invent hours and two open tabs do not count twice.
 */
export async function recordActivity(userId, { chatBytes, chatMessages }) {
  const now = Date.now()
  const gap = now - (lastBeat.get(userId) ?? 0)
  lastBeat.set(userId, now)
  const seconds = gap <= LONGEST_GAP ? Math.round(gap / 1000) : 0
  await Promise.all([
    addUsage(userId, { seconds, messages: 0 }),
    User.updateOne({ _id: userId }, { $inc: { activeSeconds: seconds }, $set: { lastSeenAt: new Date(now), device: { chatBytes, chatMessages, reportedAt: new Date(now) } } }),
  ])
}

export const forgetBeat = userId => lastBeat.delete(userId)

/** Counts a sent message. What it says and who receives it are not recorded. */
export async function recordSentMessage(userId) {
  await Promise.all([addUsage(userId, { messages: 1, seconds: 0 }), User.updateOne({ _id: userId }, { $inc: { messagesSent: 1 } })])
}

const lastDays = count => {
  const today = Date.parse(dayOf(Date.now()))
  return Array.from({ length: count }, (_, index) => new Date(today - (count - 1 - index) * DAY).toISOString().slice(0, 10))
}

/** One entry for each of the last days, oldest first. Quiet days are included as 0. */
export async function usagePerDay(count) {
  const days = lastDays(count)
  const [signUps, usage] = await Promise.all([
    User.aggregate([
      { $match: { createdAt: { $gte: new Date(Date.now() - (count + 1) * DAY) } } },
      { $group: { _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: TIME_ZONE } }, count: { $sum: 1 } } },
    ]),
    Usage.aggregate([
      { $match: { day: { $gte: days[0] } } },
      { $group: { _id: '$day', people: { $sum: 1 }, seconds: { $sum: '$seconds' }, messages: { $sum: '$messages' } } },
    ]),
  ])
  const signUpsOf = new Map(signUps.map(row => [row._id, row.count]))
  const usageOf = new Map(usage.map(row => [row._id, row]))
  return days.map(date => {
    const { people = 0, seconds = 0, messages = 0 } = usageOf.get(date) ?? {}
    return { date, signUps: signUpsOf.get(date) ?? 0, people, minutes: Math.round(seconds / 60), messages }
  })
}

/** Seconds of use in the last seven days. */
export async function secondsThisWeek(userId) {
  const rows = await Usage.find({ userId, day: { $gte: lastDays(7)[0] } }, 'seconds').lean()
  return rows.reduce((sum, row) => sum + row.seconds, 0)
}
