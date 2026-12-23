import type { Conversation } from '../services/types'

/** What pressing on a person will do, given the chat or request you already have with them. */
export function contactLabel(personId: string, conversations: Conversation[]) {
  const chat = conversations.find(item => item.user.id === personId)
  if (chat?.status === 'accepted') return 'Open chat'
  if (chat?.status !== 'pending') return 'Send request'
  return chat.requestedByMe ? 'Request sent' : 'Accept request'
}
