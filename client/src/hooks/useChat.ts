import { useCallback, useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import { fetchMissed, fetchPage, mergeMessages } from '../lib/messages'
import { api, ApiError, errorText, isInvalidSession, socketBase } from '../services/api'
import type { Conversation, Message, User } from '../services/types'

interface Options {
  token: string
  user: User
  /** Shows a short pop-up. */
  notify: (text: string) => void
  onInvalidSession: (message?: string) => void
}

interface StatusEvent { conversationId: string; status: 'delivered' | 'read'; at: string }
interface TypingEvent { conversationId: string; userId: string; typing: boolean }

const lastActivity = (item: Conversation) => item.lastMessage?.createdAt ?? item.createdAt
const newestFirst = (a: Conversation, b: Conversation) => lastActivity(b).localeCompare(lastActivity(a))

/** Everything about chats that is not layout: loading, live updates, drafts and sending. */
export function useChat({ token, user, notify, onInvalidSession }: Options) {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('ready')
  const [hasOlder, setHasOlder] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [typing, setTyping] = useState(false)
  const [connected, setConnected] = useState(false)

  // Socket handlers live for a long time, so they read the latest values from refs.
  const socketRef = useRef<Socket | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const latest = useRef({ conversations, messages, status })
  useEffect(() => { latest.current = { conversations, messages, status } }, [conversations, messages, status])
  const typingSentAt = useRef(0)
  const stopTypingTimer = useRef<number | undefined>(undefined)
  const peerTypingTimer = useRef<number | undefined>(undefined)

  /** Returns true when the error was an expired session, which signs the user out. */
  const handleInvalidSession = useCallback((reason: unknown) => {
    if (!isInvalidSession(reason)) return false
    onInvalidSession(errorText(reason, ''))
    return true
  }, [onInvalidSession])

  const fail = useCallback((reason: unknown, fallback: string) => {
    if (!handleInvalidSession(reason)) notify(errorText(reason, fallback))
  }, [handleInvalidSession, notify])

  const refreshConversations = useCallback(async () => {
    try {
      setConversations((await api<{ conversations: Conversation[] }>('/conversations', token)).conversations)
    } catch (reason) {
      // Without a connection the "Reconnecting" notice already explains the problem.
      if (reason instanceof ApiError && reason.status === 0) return
      fail(reason, 'Could not load conversations.')
    }
  }, [token, fail])

  /** Marks a chat as read, but only while the person can really see it. */
  const markRead = useCallback(async (conversationId: string) => {
    if (activeIdRef.current !== conversationId || document.visibilityState !== 'visible' || !document.hasFocus()) return false
    setConversations(prev => prev.map(item => item.id === conversationId ? { ...item, unread: 0 } : item))
    // If this fails, the chat is marked again on the next message, focus or reconnect.
    try { await api(`/conversations/${conversationId}/read`, token, { method: 'POST' }) }
    catch (reason) { handleInvalidSession(reason) }
    return true
  }, [token, handleInvalidSession])

  const loadLatest = useCallback(async (conversationId: string) => {
    setStatus('loading')
    try {
      const page = await fetchPage(conversationId, token)
      if (activeIdRef.current !== conversationId) return // another chat was opened meanwhile
      setMessages(prev => mergeMessages(prev, page.messages))
      setHasOlder(page.hasMore)
      setStatus('ready')
      await markRead(conversationId)
    } catch (reason) {
      if (activeIdRef.current !== conversationId) return
      setStatus('error')
      fail(reason, 'Could not load this conversation.')
    }
  }, [token, fail, markRead])

  const catchUp = useCallback(async () => {
    const conversationId = activeIdRef.current
    if (conversationId && latest.current.status !== 'ready') await loadLatest(conversationId)
    else if (conversationId) {
      try {
        const missed = await fetchMissed(conversationId, token, latest.current.messages)
        if (activeIdRef.current === conversationId) {
          const oldest = missed.messages[0]?.createdAt ?? ''
          // If the gap was too long to fill, drop what came before it so no hole is hidden.
          setMessages(prev => mergeMessages(missed.complete ? prev : prev.filter(item => item.createdAt >= oldest), missed.messages))
          if (!missed.complete) setHasOlder(true)
          await markRead(conversationId)
        }
      } catch (reason) { handleInvalidSession(reason) }
    }
    await refreshConversations()
  }, [token, loadLatest, markRead, refreshConversations, handleInvalidSession])

  // The state changes only after the server answers, not during the effect.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { void refreshConversations() }, [refreshConversations])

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
      if (error.data?.code === 'INVALID_SESSION') onInvalidSession(error.message)
    })

    socket.on('message:new', (incoming: Message) => {
      const { conversationId } = incoming
      const mine = incoming.senderId === user.id
      if (activeIdRef.current === conversationId) {
        setMessages(prev => mergeMessages(prev, [incoming]))
        if (!mine) setTyping(false)
      }
      if (!latest.current.conversations.some(item => item.id === conversationId)) void refreshConversations()
      else setConversations(prev => prev.map(item => item.id === conversationId
        ? { ...item, lastMessage: incoming, unread: mine ? 0 : item.unread + 1 } : item).sort(newestFirst))
      if (!mine) void markRead(conversationId) // puts unread back to 0 when the chat is on screen
    })
    socket.on('message:status', ({ conversationId, status: next, at }: StatusEvent) => {
      if (conversationId !== activeIdRef.current) return
      setMessages(prev => prev.map(item => item.senderId === user.id
        ? { ...item, deliveredAt: item.deliveredAt ?? at, readAt: item.readAt ?? (next === 'read' ? at : null) } : item))
    })
    socket.on('presence:update', ({ userId, online }: { userId: string; online: boolean }) => {
      setConversations(prev => prev.map(item => item.user.id === userId ? { ...item, user: { ...item.user, online } } : item))
    })
    socket.on('user:updated', (person: User) => {
      setConversations(prev => prev.map(item => item.user.id === person.id ? { ...item, user: { ...item.user, ...person } } : item))
    })
    socket.on('typing:update', (event: TypingEvent) => {
      if (event.conversationId !== activeIdRef.current || event.userId === user.id) return
      window.clearTimeout(peerTypingTimer.current)
      setTyping(event.typing)
      // If their "stopped typing" update gets lost, stop showing it anyway.
      if (event.typing) peerTypingTimer.current = window.setTimeout(() => setTyping(false), 5000)
    })
    return () => { socketRef.current = null; socket.disconnect() }
  }, [token, user.id, catchUp, markRead, refreshConversations, onInvalidSession])

  // Messages that arrived while the window was in the background count as read once the person returns.
  useEffect(() => {
    const onReturn = () => { if (activeIdRef.current) void markRead(activeIdRef.current) }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => { window.removeEventListener('focus', onReturn); document.removeEventListener('visibilitychange', onReturn) }
  }, [markRead])

  const stopTyping = useCallback(() => {
    window.clearTimeout(stopTypingTimer.current)
    if (typingSentAt.current && activeIdRef.current) socketRef.current?.emit('typing:set', { conversationId: activeIdRef.current, typing: false })
    typingSentAt.current = 0
  }, [])

  const switchTo = (conversationId: string | null) => {
    stopTyping()
    activeIdRef.current = conversationId
    setActiveId(conversationId)
    setMessages([])
    setHasOlder(false)
    setLoadingOlder(false)
    setTyping(false)
  }

  const openConversation = async (conversationId: string) => {
    if (activeIdRef.current !== conversationId) switchTo(conversationId)
    await loadLatest(conversationId)
  }

  const startConversation = async (personId: string) => {
    try {
      const { conversation } = await api<{ conversation: Conversation }>('/conversations', token, { method: 'POST', body: JSON.stringify({ userId: personId }) })
      setConversations(prev => prev.some(item => item.id === conversation.id) ? prev : [{ ...conversation, lastMessage: null, unread: 0 }, ...prev])
      void openConversation(conversation.id)
      return true
    } catch (reason) {
      fail(reason, 'Could not start this conversation.')
      return false
    }
  }

  const loadOlder = async () => {
    const conversationId = activeIdRef.current
    const before = messages[0]?.id
    if (!conversationId || !before || loadingOlder) return
    setLoadingOlder(true)
    try {
      const page = await fetchPage(conversationId, token, { before })
      if (activeIdRef.current !== conversationId) return
      setMessages(prev => mergeMessages(prev, page.messages))
      setHasOlder(page.hasMore)
    } catch (reason) { fail(reason, 'Could not load older messages.') }
    finally { if (activeIdRef.current === conversationId) setLoadingOlder(false) }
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
    // If the server does not accept the message, the text goes back into that chat's box.
    const restore = (text: string) => {
      setDrafts(prev => ({ ...prev, [conversationId]: prev[conversationId] ? `${content}\n${prev[conversationId]}` : content }))
      notify(text)
    }
    socket.timeout(10_000).emit('message:send', { conversationId, content }, (timedOut: Error | null, result?: { error?: string }) => {
      if (timedOut) restore('Could not confirm that your message was sent. Check the chat before sending it again.')
      else if (result?.error) restore(result.error)
    })
  }

  return {
    conversations,
    active: conversations.find(item => item.id === activeId) ?? null,
    messages, status, hasOlder, loadingOlder, typing, connected, draft,
    setDraft, send, loadOlder, openConversation, startConversation,
    closeConversation: () => switchTo(null),
  }
}
