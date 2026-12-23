export interface User {
  id: string
  name: string
  username: string
  email?: string
  avatar: string
  bio?: string
  /** Only present on your own account. */
  role?: 'user' | 'owner'
  sharesLocation?: boolean
  online?: boolean
}

export interface Message {
  id: string
  conversationId: string
  senderId: string
  content: string
  createdAt: string
  /** Lets the server check later that this message is real, if you attach it to a report. */
  proof?: string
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

/** What the owner set for the whole website. Everyone can read it. */
export interface SiteSettings {
  signupsOpen: boolean
  paused: boolean
  announcement: string
}

export interface AdminUser {
  id: string
  name: string
  username: string
  avatar: string
  role: 'user' | 'owner'
  createdAt: string
  suspendedAt: string | null
  lastSeenAt: string | null
  activeSeconds: number
}

export interface AdminReport extends Report {
  /** Null when that account was deleted. The same goes for the reported user. */
  reporterUsername: string | null
  reportedUser: Pick<AdminUser, 'id' | 'name' | 'username' | 'role' | 'suspendedAt'> | null
  /** The messages that the reporter chose to attach. */
  evidence: { fromReporter: boolean; content: string; createdAt: string; verified: boolean }[]
}

export interface AdminUserDetails extends AdminUser {
  email: string
  bio: string
  online: boolean
  reportsAbout: number
  reportsSent: number
  weekSeconds: number
  messagesSent: number
  /** Reported by the device they used last. */
  device: { chatBytes: number; chatMessages: number; reportedAt: string } | null
  location: { latitude: number; longitude: number; updatedAt: string } | null
  storage: { accountBytes: number; waitingMessages: number; waitingBytes: number }
}

export interface AdminOverview {
  stats: { total: number; online: number; newThisWeek: number; suspended: number; openReports: number; openErrors: number }
  days: { date: string; signUps: number; people: number; minutes: number; messages: number }[]
  areas: { latitude: number; longitude: number; people: number }[]
  server: { databaseBytes: number | null; startedAt: string }
}

export interface AdminAction {
  id: string
  action: string
  target: string
  detail: string
  createdAt: string
}

/** One bug, however often it happened. */
export interface AdminError {
  id: string
  source: 'browser' | 'server'
  message: string
  stack: string
  place: string
  browser: string
  version: string
  count: number
  status: 'open' | 'fixed'
  cameBack: boolean
  firstSeenAt: string
  lastSeenAt: string
}
