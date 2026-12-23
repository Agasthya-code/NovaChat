export interface User {
  id: string
  name: string
  username: string
  email?: string
  avatar: string
  bio?: string
  /** Only present on your own account. */
  role?: 'user' | 'admin'
  online?: boolean
}

export interface Message {
  id: string
  conversationId: string
  senderId: string
  content: string
  createdAt: string
}

/** A chat or a chat request, as the server describes it. It holds no messages. */
export interface ServerConversation {
  id: string
  status: 'pending' | 'accepted' | 'closed'
  requestedByMe: boolean
  createdAt: string
  user: User
  /** You have read every message up to this time. */
  readUpTo: string
  /** The same for the other person. These two decide the ticks. */
  peerDeliveredUpTo: string
  peerReadUpTo: string
}

/** The same chat, together with what this device knows about its messages. */
export interface Conversation extends ServerConversation {
  lastMessage: Message | null
  unread: number
}

export interface AuthResponse {
  token: string
  user: User
}

export interface MessagePage {
  messages: Message[]
  hasMore: boolean
}

/** Counted on this device, because the server keeps no history. */
export interface ChatStats {
  chats: number
  sent: number
  received: number
  unread: number
}

export type ReportStatus = 'open' | 'resolved' | 'dismissed'

interface Report {
  id: string
  kind: 'user' | 'bug'
  reason: string
  details: string
  status: ReportStatus
  createdAt: string
}

export interface OwnReport extends Report {
  reportedUsername: string | null
}

export interface AdminUser {
  id: string
  name: string
  username: string
  role: 'user' | 'admin'
  createdAt: string
  suspendedAt: string | null
}

export interface AdminReport extends Report {
  reporterUsername: string
  reportedUser: Omit<AdminUser, 'createdAt'> | null
}

export interface AdminStats {
  total: number
  online: number
  newThisWeek: number
  suspended: number
  openReports: number
}
