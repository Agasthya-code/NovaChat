// Admins look after accounts and reports. They must never see private messages,
// so nothing in this file may read the messages or conversations tables.
import { db } from '../config/database.js'

export const PAGE_SIZE = 25

export function countUsers() {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
  return {
    ...db.prepare(`SELECT COUNT(*) AS total, COUNT(suspended_at) AS suspended,
      COUNT(CASE WHEN created_at >= ? THEN 1 END) AS newThisWeek FROM users`).get(weekAgo),
    openReports: db.prepare("SELECT COUNT(*) AS count FROM reports WHERE status = 'open'").get().count,
  }
}

export function listUsers({ query, suspendedOnly, page }) {
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`
  const rows = db.prepare(`SELECT id, name, username, avatar, role, created_at AS createdAt, suspended_at AS suspendedAt FROM users
    WHERE (username LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\') ${suspendedOnly ? 'AND suspended_at IS NOT NULL' : ''}
    ORDER BY created_at DESC, id LIMIT ? OFFSET ?`).all(like, like, PAGE_SIZE + 1, page * PAGE_SIZE)
  return { users: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE }
}

export function setSuspended(id, suspended) {
  db.prepare('UPDATE users SET suspended_at = ? WHERE id = ?').run(suspended ? new Date().toISOString() : null, id)
}

export function listReports({ status, page }) {
  const rows = db.prepare(`SELECT r.id, r.kind, r.reason, r.details, r.status, r.created_at AS createdAt,
      reporter.username AS reporterUsername,
      reported.id AS reportedId, reported.name AS reportedName, reported.username AS reportedUsername,
      reported.role AS reportedRole, reported.suspended_at AS reportedSuspendedAt
    FROM reports r JOIN users reporter ON reporter.id = r.reporter_id LEFT JOIN users reported ON reported.id = r.reported_user_id
    WHERE r.status = ? ORDER BY r.created_at DESC, r.id LIMIT ? OFFSET ?`).all(status, PAGE_SIZE + 1, page * PAGE_SIZE)
  const reports = rows.slice(0, PAGE_SIZE).map(({ reportedId, reportedName, reportedUsername, reportedRole, reportedSuspendedAt, ...report }) => ({
    ...report,
    reportedUser: reportedId ? { id: reportedId, name: reportedName, username: reportedUsername, role: reportedRole, suspendedAt: reportedSuspendedAt } : null,
  }))
  return { reports, hasMore: rows.length > PAGE_SIZE }
}

export function setReportStatus(id, status) {
  return db.prepare('UPDATE reports SET status = ?, updated_at = ? WHERE id = ?').run(status, new Date().toISOString(), id).changes > 0
}
