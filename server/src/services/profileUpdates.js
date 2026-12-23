import { listPeerIds } from './conversations.js'
import { findPublicProfile } from './users.js'

/** Shows a changed name, username or bio at once to everyone who shares a chat with this person. */
export async function announceProfile(io, userId) {
  const profile = await findPublicProfile(userId)
  for (const peerId of await listPeerIds(userId)) io.to(`user:${peerId}`).emit('user:updated', profile)
}
