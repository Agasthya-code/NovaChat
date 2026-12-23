// npm run make-owner <username>
// Makes one existing account the owner, the only account that can open the admin panel.
// NovaChat has one owner, so a previous one becomes a normal user.
import { User } from '../models/User.js'
import { withDatabase } from './withDatabase.js'

const username = (process.argv[2] ?? '').replace(/^@/, '').trim().toLowerCase()
if (!username) {
  console.error('Give a username, for example: npm run make-owner asha')
  process.exit(1)
}

await withDatabase(async () => {
  const user = await User.findOne({ username }).lean()
  if (!user) {
    console.error(`No account has the username "${username}". Register it in NovaChat first.`)
    return 1
  }
  // This also clears the "admin" role that older versions of NovaChat gave out.
  await User.updateMany({ _id: { $ne: user._id }, role: { $ne: 'user' } }, { role: 'user' })
  await User.updateOne({ _id: user._id }, { role: 'owner', suspendedAt: null })
  console.log(`@${username} is now the owner. Sign in on the admin website with that account.`)
})
