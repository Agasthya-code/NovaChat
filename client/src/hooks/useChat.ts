import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import { createDeviceStore, readKeepMode, writeKeepMode, type KeepMode } from '../lib/deviceStore'
import { addMessages, newId, type MessagesByChat } from '../lib/messages'
import { api, ApiError, errorText, isInvalidSession, socketBase } from '../services/api'
import type { ChatStats, Conversation, Message, MessagePage, ServerConversation, SiteSettings, User } from '../services/types'
import { useLatestState } from './useLatestState'

interface Options {
  token: string
  user: User
  /** Shows a short pop-up. */
  notify: (text: string) => void
  onInvalidSession: (message?: string) => void
  onSiteChange: (site: SiteSettings) => void
}

interface StatusEvent { conversationId: string; userId: string; deliveredUpTo?: string; readUpTo?: string }
interface TypingEvent { conversationId: string; userId: string; typing: boolean }

const PAGE_SIZE = 50

const lastActivity = (item: Conversation) => item.lastMessage?.createdAt ?? item.createdAt
const newestFirst = (a: Conversation, b: Conversation) => lastActivity(b).localeCompare(lastActivity(a))
// Every time is an ISO text such as 2026-12-23T06:43:41.000Z, so comparing the text compares the time.
const later = (a: string, b?: string) => b && b > a ? b : a

/** Everything about chats that is not layout: loading, saving on this device, live updates, drafts and sending. */
export function useChat({ token, user, notify, onInvalidSession, onSiteChange }: Options) {
  const [chats, updateChats, latestChats] = useLatestState<ServerConversation[]>([])
  const [messagesByChat, updateMessages, latestMessages] = useLatestState<MessagesByChat>({})
  const [loaded, setLoaded] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [shownFrom, setShownFrom] = useState('') // time of the oldest message on screen
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [typing, setTyping] = useState(false)
  const [connected, setConnected] = useState(false)
  const [keepMode, setKeepModeState] = useState(() => readKeepMode(user.id))
  const store = useMemo(() => createDeviceStore(user.id), [user.id])

  // Socket handlers live for a long time, so they read the latest values from refs.
  const socketRef = useRef<Socket | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const typingSentAt = useRef(0)
  const stopTypingTimer = useRef<number | undefined>(undefined)
  const peerTypingTimer = useRef<number | undefined>(undefined)
  const unconfirmed = useRef<{ id: string; conversationId: string; content: string } | null>(null)

  const fail = useCallback((reason: unknown, fallback: string) => {
    if (isInvalidSession(reason)) onInvalidSession(errorText(reason, ''))
    else notify(errorText(reason, fallback))
  }, [onInvalidSession, notify])

  const refreshConversations = useCallback(async () => {
    try {
      const { conversations } = await api<{ conversations: ServerConversation[] }>('/conversations', token)
      updateChats(() => conversations)
    } catch (reason) {
      // Without a connection the "Reconnecting" notice already explains the problem.
      if (reason instanceof ApiError && reason.status === 0) return
      fail(reason, 'Could not load conversations.')
    }
  }, [token, fail, updateChats])

  const isUnread = useCallback((message: Message) => {
    const chat = latestChats.current.find(item => item.id === message.conversationId)
    return message.senderId !== user.id && message.createdAt > (chat?.readUpTo ?? '')
  }, [user.id, latestChats])

  /** Marks a chat as read, but only while the person can really see it. */
  const markRead = useCallback((conversationId: string | null) => {
    if (!conversationId || activeIdRef.current !== conversationId || document.visibilityState !== 'visible' || !document.hasFocus()) return
    const messages = latestMessages.current[conversationId] ?? []
    const upTo = messages.findLast(isUnread)?.createdAt
    if (!upTo) return
    updateChats(all => all.map(item => item.id === conversationId ? { ...item, readUpTo: upTo } : item))
    socketRef.current?.emit('message:read', { conversationId, upTo })
    // In "clear" mode only unread messages are on the disk, so read ones leave it now.
    if (readKeepMode(user.id) === 'clear') void store.removeChat(conversationId).catch(() => {})
  }, [user.id, store, isUnread, latestMessages, updateChats])

  /**
   * Shows messages and saves them on this device. Returns false when saving
   * failed. Then the server must keep its copy, so it is not told.
   */
  const receive = useCallback(async (incoming: Message[]) => {
    updateMessages(all => addMessages(all, incoming))
    // Unread messages are saved in "clear" mode too. Otherwise closing the page would lose them unseen.
    const toSave = readKeepMode(user.id) === 'save' ? incoming : incoming.filter(isUnread)
    let saved = true
    try { if (toSave.length) await store.save(toSave) }
    catch {
      saved = false
      notify('This browser could not save your messages. Free some storage space, or leave private browsing.')
    }
    markRead(activeIdRef.current)
    return saved
  }, [user.id, store, isUnread, notify, markRead, updateMessages])

  /** Tells the server that this device has the messages. It then deletes its copies. */
  const confirm = useCallback(async (messages: Message[]) => {
    const answer = await socketRef.current?.timeout(10_000).emitWithAck('message:received', { ids: messages.map(item => item.id) })
    return Boolean(answer?.confirmed)
  }, [])

  /** Runs after every connect: loads the list, then the messages that waited on the server. */
  const catchUp = useCallback(async () => {
    await refreshConversations() // first, because it knows what is already read
    try {
      for (let hasMore = true; hasMore;) {
        const page = await api<MessagePage>('/messages/waiting', token)
        if (!page.messages.length || !(await receive(page.messages)) || !(await confirm(page.messages))) return
        hasMore = page.hasMore
      }
    } catch (reason) {
      // What did not arrive now still waits on the server for the next connect.
      if (isInvalidSession(reason)) onInvalidSession(errorText(reason, ''))
    }
  }, [token, refreshConversations, receive, confirm, onInvalidSession])

  useEffect(() => {
    store.load()
      .then(messages => updateMessages(all => addMessages(all, messages)))
      .catch(() => notify('This browser does not let NovaChat save chats, so they disappear when you close the page.'))
      .finally(() => { setLoaded(true); markRead(activeIdRef.current) })
  }, [store, notify, markRead, updateMessages])

  useEffect(() => {
    const socket = io(socketBase, { auth: { token }, transports: ['websocket', 'polling'] })
    socketRef.current = socket

    socket.on('connect', () => { setConnected(true); void catchUp() })
    socket.on('disconnect', reason => {
      setConnected(false)
      setTyping(false)
      // Socket.IO reconnects by itself, except when the server closed the connection.
      if (reason === 'io server disconnect') window.setTimeout(() => { if (socketRef.current === socket) socket.connect() }, 1000)
    })
    socket.on('connect_error', (error: Error & { data?: { code?: string } }) => {
      setConnected(false)
      if (error.data?.code === 'INVALID_SESSION') return onInvalidSession(error.message)
      // Socket.IO retries a lost connection by itself, but not one that the server refused (for example while NovaChat is paused).
      if (!socket.active) window.setTimeout(() => { if (socketRef.current === socket) socket.connect() }, 5000)
    })

    socket.on('message:new', async (incoming: Message) => {
      const mine = incoming.senderId === user.id
      if (!mine && activeIdRef.current === incoming.conversationId) setTyping(false)
      if (!latestChats.current.some(item => item.id === incoming.conversationId)) await refreshConversations()
      if (await receive([incoming]) && !mine) await confirm([incoming]).catch(() => {}) // the next connect confirms it
    })
    socket.on('message:status', ({ conversationId, userId, deliveredUpTo, readUpTo }: StatusEvent) => {
      updateChats(all => all.map(item => item.id !== conversationId ? item
        : userId === user.id ? { ...item, readUpTo: later(item.readUpTo, readUpTo) }
          : { ...item, peerDeliveredUpTo: later(item.peerDeliveredUpTo, deliveredUpTo), peerReadUpTo: later(item.peerReadUpTo, readUpTo) }))
    })
    socket.on('site:changed', onSiteChange)
    socket.on('conversations:changed', () => void refreshConversations())
    socket.on('presence:update', ({ userId, online }: { userId: string; online: boolean }) => {
      updateChats(all => all.map(item => item.user.id === userId ? { ...item, user: { ...item.user, online } } : item))
    })
    socket.on('user:updated', (person: User) => {
      updateChats(all => all.map(item => item.user.id === person.id ? { ...item, user: { ...item.user, ...person } } : item))
    })
    socket.on('typing:update', (event: TypingEvent) => {
      if (event.conversationId !== activeIdRef.current || event.userId === user.id) return
      window.clearTimeout(peerTypingTimer.current)
      setTyping(event.typing)
      // If their "stopped typing" update gets lost, stop showing it anyway.
      if (event.typing) peerTypingTimer.current = window.setTimeout(() => setTyping(false), 5000)
    })
    return () => { socketRef.current = null; socket.disconnect() }
  }, [token, user.id, catchUp, receive, confirm, refreshConversations, onInvalidSession, onSiteChange, latestChats, updateChats])

  // Tells the server about once a minute that someone is looking at the app, and how much chat history
  // is saved here. The server measures the time itself. The privacy note describes this.
  useEffect(() => {
    if (!connected) return
    const report = () => {
      if (document.visibilityState !== 'visible') return
      const saved = readKeepMode(user.id) === 'save' ? Object.values(latestMessages.current).flat() : []
      const encoder = new TextEncoder()
      socketRef.current?.emit('app:active', { chatMessages: saved.length, chatBytes: saved.reduce((sum, item) => sum + encoder.encode(JSON.stringify(item)).length, 0) })
    }
    report()
    const timer = window.setInterval(report, 60_000)
    document.addEventListener('visibilitychange', report)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', report) }
  }, [connected, user.id, latestMessages])

  // Messages that arrived while the window was in the background count as read once the person returns.
  useEffect(() => {
    const onReturn = () => markRead(activeIdRef.current)
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => { window.removeEventListener('focus', onReturn); document.removeEventListener('visibilitychange', onReturn) }
  }, [markRead])

  const conversations = useMemo(() => chats.map((chat): Conversation => {
    const messages = messagesByChat[chat.id] ?? []
    return {
      ...chat,
      lastMessage: messages.at(-1) ?? null,
      unread: messages.filter(item => item.senderId !== user.id && item.createdAt > chat.readUpTo).length,
    }
  }).sort(newestFirst), [chats, messagesByChat, user.id])

  const stopTyping = useCallback(() => {
    window.clearTimeout(stopTypingTimer.current)
    if (typingSentAt.current && activeIdRef.current) socketRef.current?.emit('typing:set', { conversationId: activeIdRef.current, typing: false })
    typingSentAt.current = 0
  }, [])

  const openConversation = (conversationId: string | null) => {
    if (activeIdRef.current === conversationId) return
    stopTyping()
    activeIdRef.current = conversationId
    setActiveId(conversationId)
    setTyping(false)
    const all = conversationId ? messagesByChat[conversationId] ?? [] : []
    setShownFrom(all.length > PAGE_SIZE ? all[all.length - PAGE_SIZE].createdAt : '')
    markRead(conversationId)
  }

  const activeMessages = activeId ? messagesByChat[activeId] ?? [] : []
  const firstShown = Math.max(0, activeMessages.findIndex(item => item.createdAt >= shownFrom))
  const loadOlder = () => setShownFrom(firstShown > PAGE_SIZE ? activeMessages[firstShown - PAGE_SIZE].createdAt : '')

  /** Sends one change to the server, then loads the list again. */
  const change = async (path: string, options: RequestInit, fallback: string) => {
    try {
      const result = await api<{ status: ServerConversation['status'] }>(path, token, options)
      await refreshConversations()
      return result.status
    } catch (reason) {
      fail(reason, fallback)
      return null
    }
  }

  /** Opens the chat with this person, accepts their request, or sends one. */
  const contact = async (person: User) => {
    const existing = conversations.find(item => item.user.id === person.id)
    if (existing?.status === 'accepted') { openConversation(existing.id); return true }
    if (existing?.status === 'pending' && existing.requestedByMe) return false
    const status = await change('/conversations', { method: 'POST', body: JSON.stringify({ userId: person.id }) }, 'The request was not sent.')
    if (status === 'pending') notify(`Request sent. You can chat once ${person.name} accepts.`)
    const chat = latestChats.current.find(item => item.user.id === person.id)
    if (status !== 'accepted' || !chat) return false
    openConversation(chat.id)
    return true
  }

  const acceptRequest = async (conversationId: string) => {
    if (await change(`/conversations/${conversationId}/accept`, { method: 'POST' }, 'The request was not accepted.')) openConversation(conversationId)
  }

  /** Declines a request, takes back your own, or ends a chat. */
  const closeChat = (conversationId: string) => change(`/conversations/${conversationId}`, { method: 'DELETE' }, 'Nothing was changed.')

  const setKeepMode = async (mode: KeepMode) => {
    const all = Object.values(latestMessages.current).flat()
    try {
      if (mode === 'save') await store.save(all)
      else {
        const read = all.filter(item => !isUnread(item))
        await store.remove(read)
      }
      writeKeepMode(user.id, mode)
      setKeepModeState(mode)
    } catch { notify('This browser could not change the setting. Try again.') }
  }

  const clearMessages = async (conversationId?: string) => {
    try {
      await (conversationId ? store.removeChat(conversationId) : store.removeAll())
      updateMessages(all => conversationId ? { ...all, [conversationId]: [] } : {})
    } catch { notify('This browser could not delete the messages. Try again.') }
  }

  const setDraft = (value: string) => {
    if (!activeId) return
    setDrafts(prev => ({ ...prev, [activeId]: value }))
    if (!value.trim()) return stopTyping()
    if (Date.now() - typingSentAt.current > 2000) {
      typingSentAt.current = Date.now()
      socketRef.current?.emit('typing:set', { conversationId: activeId, typing: true })
    }
    window.clearTimeout(stopTypingTimer.current)
    stopTypingTimer.current = window.setTimeout(stopTyping, 1600)
  }

  const draft = activeId ? drafts[activeId] ?? '' : ''

  const send = () => {
    const socket = socketRef.current
    const content = draft.trim()
    if (!content || !activeId) return
    if (content.length > 4000) return notify('Messages can have at most 4000 characters.')
    if (!socket?.connected) return notify('You are offline. Your text stays here until NovaChat reconnects.')
    const conversationId = activeId
    stopTyping()
    setDrafts(prev => ({ ...prev, [conversationId]: '' }))
    // Sending the same text again after a lost answer uses the same id, so it cannot arrive twice.
    const last = unconfirmed.current
    const id = last?.conversationId === conversationId && last.content === content ? last.id : newId()
    unconfirmed.current = null
    // If the server does not accept the message, the text goes back into that chat's box.
    const restore = (text: string) => {
      setDrafts(prev => ({ ...prev, [conversationId]: prev[conversationId] ? `${content}\n${prev[conversationId]}` : content }))
      notify(text)
    }
    socket.timeout(10_000).emit('message:send', { id, conversationId, content }, (timedOut: Error | null, result?: { error?: string; message?: Message }) => {
      if (timedOut) {
        unconfirmed.current = { id, conversationId, content }
        restore('Could not confirm that your message was sent. You can send it again.')
      } else if (result?.message) void receive([result.message])
      else restore(result?.error ?? 'The message was not sent. Try again.')
    })
  }

  const everything = Object.values(messagesByChat).flat()
  const sent = everything.filter(item => item.senderId === user.id).length
  const stats: ChatStats = {
    chats: conversations.filter(item => item.status === 'accepted').length,
    sent,
    received: everything.length - sent,
    unread: conversations.reduce((sum, item) => sum + item.unread, 0),
  }

  // A closed chat stays in the list only while this device still has its messages.
  const visible = conversations.filter(item => item.status === 'accepted' || (item.status === 'closed' && item.lastMessage))

  return {
    conversations: visible,
    requests: conversations.filter(item => item.status === 'pending'),
    active: visible.find(item => item.id === activeId) ?? null,
    messages: activeMessages.slice(firstShown), allActiveMessages: activeMessages, loading: !loaded, hasOlder: firstShown > 0,
    typing, connected, draft, stats, keepMode,
    setDraft, send, loadOlder, openConversation, contact, acceptRequest, closeChat, setKeepMode, clearMessages,
  }
}
