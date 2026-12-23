import { randomUUID } from 'node:crypto'
import { db } from '../config/database.js'

export const USER_REASONS = ['spam', 'harassment', 'impersonation', 'other']

export function hasOpenReport(reporterId, reportedUserId) {
  return Boolean(db.prepare("SELECT 1 FROM reports WHERE reporter_id = ? AND reported_user_id = ? AND status = 'open'").get(reporterId, reportedUserId))
}

export function createReport({ kind, reporterId, reportedUserId = null, reason, details }) {
  const now = new Date().toISOString()
  db.prepare('INSERT INTO reports (id, kind, reporter_id, reported_user_id, reason, details, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), kind, reporterId, reportedUserId, reason, details, now, now)
}

export function listOwnReports(reporterId) {
  return db.prepare(`SELECT r.id, r.kind, r.reason, r.details, r.status, r.created_at AS createdAt, u.username AS reportedUsername
    FROM reports r LEFT JOIN users u ON u.id = r.reported_user_id
    WHERE r.reporter_id = ? ORDER BY r.created_at DESC LIMIT 50`).all(reporterId)
}
