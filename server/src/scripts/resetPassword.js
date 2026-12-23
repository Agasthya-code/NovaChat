// npm run reset-password <username>
// For someone who forgot their password: prints a temporary one and signs them out everywhere.
import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { User } from '../models/User.js'
import { changePassword } from '../services/users.js'
import { withDatabase } from './withDatabase.js'

const username = (process.argv[2] ?? '').replace(/^@/, '').trim().toLowerCase()
if (!username) {
  console.error('Give a username, for example: npm run reset-password asha')
  process.exit(1)
}

await withDatabase(async () => {
  const user = await User.findOne({ username }).lean()
  if (!user) {
    console.error(`No account has the username "${username}".`)
    return 1
  }
  const temporary = randomBytes(9).toString('base64url')
  await changePassword(user._id, await bcrypt.hash(temporary, 12))
  console.log(`Temporary password for @${username}: ${temporary}`)
  console.log('Sign in with it, then choose your own under Your account > Password.')
})
