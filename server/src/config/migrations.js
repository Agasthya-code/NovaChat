import { existsSync } from 'node:fs'

const hasUsersTable = db => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get())

/**
 * Brings an older database up to date. SQLite keeps a number, user_version, in
 * the file, so each step runs once. Steps only add things; nothing is removed.
 */
export function migrate(db, dbPath) {
  if (db.pragma('user_version', { simple: true }) >= 1) return
  if (hasUsersTable(db) && db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
    const backupPath = dbPath.replace(/(\.sqlite)?$/, '.before-profiles.sqlite')
    if (!existsSync(backupPath)) db.prepare('VACUUM INTO ?').run(backupPath)
    console.log(`[NovaChat] Upgrading the database. A copy of the old one is at ${backupPath}`)
  }
  return () => db.transaction(() => {
    db.exec(`
      ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user', 'admin'));
      ALTER TABLE users ADD COLUMN suspended_at TEXT;
      ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE reports (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK(kind IN ('user', 'bug')),
        reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reported_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        reason TEXT NOT NULL,
        details TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'resolved', 'dismissed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK((kind = 'user') = (reported_user_id IS NOT NULL))
      );
      CREATE INDEX reports_status_idx ON reports(status, created_at);
      CREATE INDEX reports_reporter_idx ON reports(reporter_id, created_at);
    `)
    db.pragma('user_version = 1')
  })()
}
