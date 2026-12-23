// npm run make-admin <username>     gives an existing account the admin role
// npm run remove-admin <username>   takes it away again
import dotenv from 'dotenv'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../.env'), quiet: true })
const [role, input = ''] = process.argv.slice(2)
const username = input.replace(/^@/, '').trim()

if (!['admin', 'user'].includes(role) || !username) {
  console.error('Give a username, for example: npm run make-admin asha')
  process.exit(1)
}

const { db } = await import('../config/database.js')
const { changes } = db.prepare('UPDATE users SET role = ? WHERE username = ? COLLATE NOCASE').run(role, username)
db.close()
if (!changes) {
  console.error(`No account has the username "${username}". Register it in NovaChat first.`)
  process.exit(1)
}
console.log(role === 'admin' ? `@${username} is now an administrator. Refresh NovaChat to see the Admin screen.` : `@${username} is no longer an administrator.`)
