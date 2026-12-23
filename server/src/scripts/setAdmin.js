// npm run make-admin <username>     gives an existing account the admin role
// npm run remove-admin <username>   takes it away again
import { User } from '../models/User.js'
import { withDatabase } from './withDatabase.js'

const [role, input = ''] = process.argv.slice(2)
const username = input.replace(/^@/, '').trim().toLowerCase()

if (!['admin', 'user'].includes(role) || !username) {
  console.error('Give a username, for example: npm run make-admin asha')
  process.exit(1)
}

await withDatabase(async () => {
  const { matchedCount } = await User.updateOne({ username }, { role })
  if (!matchedCount) {
    console.error(`No account has the username "${username}". Register it in NovaChat first.`)
    return 1
  }
  console.log(role === 'admin' ? `@${username} is now an administrator. Refresh NovaChat to see the Admin screen.` : `@${username} is no longer an administrator.`)
})
