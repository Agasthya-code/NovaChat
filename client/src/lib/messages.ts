import type { Message } from '../services/types'

/**
 * Joins two lists without duplicates, oldest first. A message that is already
 * here never changes, so nobody can rewrite your copy by sending its id again.
 */
export function mergeMessages(current: Message[], incoming: Message[]) {
  const known = new Set(current.map(item => item.id))
  const added = incoming.filter(item => !known.has(item.id) && known.add(item.id))
  if (!added.length) return current
  return [...current, ...added].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

/** Messages of all chats, by chat id. */
export type MessagesByChat = Record<string, Message[]>

export function addMessages(all: MessagesByChat, incoming: Message[]) {
  const next = { ...all }
  for (const id of new Set(incoming.map(item => item.conversationId))) {
    next[id] = mergeMessages(next[id] ?? [], incoming.filter(item => item.conversationId === id))
  }
  return next
}

/** A random id. crypto.randomUUID() is missing when you open the app from a phone over plain http. */
export function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
