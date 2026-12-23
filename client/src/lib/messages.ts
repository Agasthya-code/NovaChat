import { api } from '../services/api'
import type { Message, MessagePage } from '../services/types'

/** Joins two lists without duplicates, oldest first. The incoming copy wins because it has newer ticks. */
export function mergeMessages(current: Message[], incoming: Message[]) {
  const byId = new Map(current.map(item => [item.id, item]))
  for (const item of incoming) byId.set(item.id, { ...byId.get(item.id), ...item })
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export const fetchPage = (conversationId: string, token: string, options: { before?: string; limit?: number } = {}) => {
  const params = new URLSearchParams()
  if (options.before) params.set('before', options.before)
  if (options.limit) params.set('limit', String(options.limit))
  return api<MessagePage>(`/conversations/${conversationId}/messages?${params}`, token)
}

const MAX_CATCH_UP_PAGES = 10

/**
 * After a reconnect: reads pages from the newest backwards until one reaches a
 * message we already have. `complete` is false when the gap was too long to fill.
 */
export async function fetchMissed(conversationId: string, token: string, known: Message[]) {
  const knownIds = new Set(known.map(item => item.id))
  let messages: Message[] = []
  let hasMore = true
  for (let page = 0; page < MAX_CATCH_UP_PAGES && hasMore; page++) {
    const result = await fetchPage(conversationId, token, { limit: 100, before: messages[0]?.id })
    messages = [...result.messages, ...messages]
    hasMore = result.hasMore
    if (result.messages.some(item => knownIds.has(item.id))) return { messages, hasMore, complete: true }
  }
  return { messages, hasMore, complete: !hasMore }
}
