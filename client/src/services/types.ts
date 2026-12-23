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
  deliveredAt: string | null
  readAt: string | null
}

export interface Conversation {
  id: string
  createdAt: string
  user: User
  lastMessage: Message | null
  unread: number
}

export interface AuthResponse {
  token: string
  user: User
}

/** `online` is only present for people who already share a chat with you. */
export type SearchResponseUser = User

export interface MessagePage {
  messages: Message[]
  hasMore: boolean
}

export interface UserStats {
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
