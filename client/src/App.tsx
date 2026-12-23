import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { io, type Socket } from 'socket.io-client'
import { ArrowLeft, Check, CheckCheck, ChevronLeft, ChevronRight, Info, LogOut, MessageCircle, Moon, PanelRightClose, Plus, Search, Send, Smile, Sparkles, Sun, X } from 'lucide-react'
import { AuthScreen } from './components/AuthScreen'
import { Avatar } from './components/Avatar'
import { ContactPanel } from './components/ContactPanel'
import { NewMessageDialog } from './components/NewMessageDialog'
import { formatTime } from './lib/format'
import { useTheme } from './lib/theme'
import { api, socketBase } from './services/api'
import type { AuthResponse, Conversation, Message, SearchResponseUser, User } from './services/types'
import './App.css'

const TOKEN_KEY = 'novachat-token'
const shortcutLabel = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K'

function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) ?? '')
  const [user, setUser] = useState<User | null>(null)
  const [authChecked, setAuthChecked] = useState(() => !localStorage.getItem(TOKEN_KEY))
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [query, setQuery] = useState('')
  const [people, setPeople] = useState<SearchResponseUser[]>([])
  const [message, setMessage] = useState('')
  const [infoOpen, setInfoOpen] = useState(() => window.matchMedia('(min-width: 1051px)').matches)
  const [collapsed, setCollapsed] = useState(false)
  const { theme, toggleTheme } = useTheme()
  const light = theme === 'light'
  const [toast, setToast] = useState('')
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list')
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [newQuery, setNewQuery] = useState('')
  const [newPeople, setNewPeople] = useState<SearchResponseUser[]>([])
  const [typingUser, setTypingUser] = useState(false)
  const feedRef = useRef<HTMLDivElement>(null)
  const socketRef = useRef<Socket | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const typingTimer = useRef<number | undefined>(undefined)
  const active = conversations.find(conversation => conversation.id === activeId) ?? null
  const filteredConversations = useMemo(() => conversations.filter(conversation => `${conversation.user.name} ${conversation.user.username} ${conversation.lastMessage?.content ?? ''}`.toLowerCase().includes(query.toLowerCase())), [conversations, query])

  const signedIn = Boolean(token && user)
  const openNewMessage = useCallback(() => { setNewQuery(''); setNewPeople([]); setNewChatOpen(true) }, [])
  const closeNewMessage = useCallback(() => setNewChatOpen(false), [])
  const showWelcome = () => { setActiveId(null); activeIdRef.current = null; setMobileView('list') }

  // Ctrl+K (or Cmd+K on a Mac) opens "New message" from anywhere in the app.
  useEffect(() => {
    if (!signedIn) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault() // otherwise some browsers jump to their own search bar
        openNewMessage()
      } else if (event.key === 'Escape') setEmojiOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [signedIn, openNewMessage])

  useEffect(() => { activeIdRef.current = activeId }, [activeId])
  useEffect(() => { if (!toast) return; const id = window.setTimeout(() => setToast(''), 3000); return () => window.clearTimeout(id) }, [toast])
  useEffect(() => { if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight }, [activeId, messages.length, typingUser])

  const logout = useCallback(() => {
    socketRef.current?.disconnect(); socketRef.current = null
    localStorage.removeItem(TOKEN_KEY); setToken(''); setUser(null); setConversations([]); setMessages([]); setActiveId(null); setPeople([]); setQuery(''); setNewChatOpen(false); setAuthChecked(true)
  }, [])

  const handleAuthenticated = (data: AuthResponse) => { localStorage.setItem(TOKEN_KEY, data.token); setToken(data.token); setUser(data.user); setAuthChecked(true) }

  useEffect(() => {
    if (!token) return
    let activeEffect = true
    api<{ user: User }>('/auth/me', token).then(result => { if (activeEffect) setUser(result.user) }).catch(() => { if (activeEffect) logout() }).finally(() => { if (activeEffect) setAuthChecked(true) })
    return () => { activeEffect = false }
  }, [token, logout])

  const refreshConversations = useCallback(async () => {
    if (!token) return
    try { const result = await api<{ conversations: Conversation[] }>('/conversations', token); setConversations(result.conversations) }
    catch (reason) { setToast(reason instanceof Error ? reason.message : 'Could not load conversations.') }
  }, [token])

  useEffect(() => {
    if (!user || !token) return
    let activeEffect = true
    api<{ conversations: Conversation[] }>('/conversations', token).then(result => { if (activeEffect) setConversations(result.conversations) }).catch(reason => { if (activeEffect) setToast(reason instanceof Error ? reason.message : 'Could not load conversations.') })
    return () => { activeEffect = false }
  }, [user, token])

  useEffect(() => {
    if (!token || !user) return
    const socket = io(socketBase, { auth: { token }, transports: ['websocket', 'polling'] })
    socketRef.current = socket
    socket.on('connect_error', error => setToast(error.message || 'Real-time connection failed.'))
    socket.on('message:new', (incoming: Message) => {
      setConversations(prev => {
        const found = prev.some(conversation => conversation.id === incoming.conversationId)
        if (!found) { void refreshConversations(); return prev }
        return prev.map(conversation => conversation.id === incoming.conversationId ? { ...conversation, lastMessage: incoming, unread: incoming.senderId !== user.id && activeIdRef.current !== incoming.conversationId ? conversation.unread + 1 : 0 } : conversation).sort((a, b) => (b.lastMessage?.createdAt ?? b.createdAt).localeCompare(a.lastMessage?.createdAt ?? a.createdAt))
      })
      if (activeIdRef.current === incoming.conversationId) {
        setMessages(prev => prev.some(messageItem => messageItem.id === incoming.id) ? prev : [...prev, incoming])
        if (incoming.senderId !== user.id) { socket.emit('message:read', { conversationId: incoming.conversationId }); void api(`/conversations/${incoming.conversationId}/read`, token, { method: 'POST' }) }
      }
    })
    socket.on('message:status', ({ conversationId, messageId, status, at }: { conversationId: string; messageId?: string; status: 'delivered' | 'read'; at: string }) => {
      setMessages(prev => prev.map(item => item.conversationId === conversationId && item.senderId === user.id && (!messageId || item.id === messageId) ? { ...item, deliveredAt: at, readAt: status === 'read' ? at : item.readAt } : item))
    })
    socket.on('presence:update', ({ userId, online }: { userId: string; online: boolean }) => {
      setConversations(prev => prev.map(conversation => conversation.user.id === userId ? { ...conversation, user: { ...conversation.user, online } } : conversation))
      setPeople(prev => prev.map(person => person.id === userId ? { ...person, online } : person))
      setNewPeople(prev => prev.map(person => person.id === userId ? { ...person, online } : person))
    })
    socket.on('typing:update', (event: { conversationId: string; userId: string; typing: boolean }) => { if (event.conversationId === activeIdRef.current && event.userId !== user.id) setTypingUser(event.typing) })
    return () => { socket.disconnect(); socketRef.current = null }
  }, [token, user, refreshConversations])

  const searchUsers = useCallback(async (search: string, setResults: (users: SearchResponseUser[]) => void) => {
    const normalized = search.trim()
    if (!token || normalized.length < 2) { setResults([]); return }
    try { const result = await api<{ users: SearchResponseUser[] }>(`/users/search?q=${encodeURIComponent(normalized)}`, token); setResults(result.users) }
    catch (reason) { setToast(reason instanceof Error ? reason.message : 'User search failed.') }
  }, [token])

  useEffect(() => { const timer = window.setTimeout(() => { void searchUsers(query, setPeople) }, 250); return () => window.clearTimeout(timer) }, [query, searchUsers])
  useEffect(() => { const timer = window.setTimeout(() => { void searchUsers(newQuery, setNewPeople) }, 250); return () => window.clearTimeout(timer) }, [newQuery, searchUsers])

  const openConversation = async (conversation: Conversation) => {
    setActiveId(conversation.id); activeIdRef.current = conversation.id; setMobileView('chat'); setTypingUser(false)
    setConversations(prev => prev.map(item => item.id === conversation.id ? { ...item, unread: 0 } : item))
    try {
      const result = await api<{ messages: Message[] }>(`/conversations/${conversation.id}/messages`, token)
      if (activeIdRef.current === conversation.id) setMessages(result.messages)
      await api(`/conversations/${conversation.id}/read`, token, { method: 'POST' })
      socketRef.current?.emit('message:read', { conversationId: conversation.id })
    } catch (reason) { setToast(reason instanceof Error ? reason.message : 'Could not load this conversation.') }
  }

  const startConversation = async (person: SearchResponseUser) => {
    try {
      const result = await api<{ conversation: Conversation }>('/conversations', token, { method: 'POST', body: JSON.stringify({ userId: person.id }) })
      setConversations(previous => previous.some(item => item.id === result.conversation.id) ? previous : [{ ...result.conversation, lastMessage: null, unread: 0 }, ...previous])
      await refreshConversations()
      setNewChatOpen(false); setNewQuery(''); setPeople([]); setQuery('')
      await openConversation(result.conversation)
    } catch (reason) { setToast(reason instanceof Error ? reason.message : 'Could not start this conversation.') }
  }

  const sendMessage = () => {
    const content = message.trim()
    if (!content || !active || !socketRef.current?.connected) { if (!socketRef.current?.connected) setToast('Reconnecting to NovaChat…'); return }
    socketRef.current.emit('typing:set', { conversationId: active.id, typing: false })
    socketRef.current.emit('message:send', { conversationId: active.id, content }, (result: { error?: string }) => { if (result?.error) setToast(result.error) })
    setMessage(''); setTypingUser(false)
  }

  const onComposerKey = (event: KeyboardEvent<HTMLTextAreaElement>) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage() } }
  const updateMessage = (value: string) => {
    setMessage(value)
    if (!active || !socketRef.current) return
    socketRef.current.emit('typing:set', { conversationId: active.id, typing: Boolean(value.trim()) })
    window.clearTimeout(typingTimer.current)
    typingTimer.current = window.setTimeout(() => socketRef.current?.emit('typing:set', { conversationId: active.id, typing: false }), 1600)
  }

  if (!authChecked) return <main className="auth-loading"><span className="brand-mark"><Sparkles size={18} fill="currentColor" /></span><span>Connecting to NovaChat…</span></main>
  if (!token || !user) return <AuthScreen onAuthenticated={handleAuthenticated} />

  const searching = query.trim().length >= 2

  return <main className="app-shell">
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileView === 'chat' ? 'mobile-hidden' : ''}`}>
      <div className="brand">
        <button className="brand-home" title="Show welcome screen" onClick={showWelcome}>
          <span className="brand-mark"><Sparkles size={17} fill="currentColor" /></span>
          {!collapsed && <span className="brand-name">nova<span>chat</span></span>}
        </button>
        {!collapsed && <button className="icon-button collapse-btn" aria-label="Collapse sidebar" onClick={() => setCollapsed(true)}><ChevronLeft size={17} /></button>}
      </div>
      {collapsed && <button className="icon-button expand-btn" aria-label="Expand sidebar" onClick={() => setCollapsed(false)}><ChevronRight size={17} /></button>}
      <button className="new-chat" onClick={openNewMessage} aria-label="New message" title={`New message (${shortcutLabel})`}>
        <Plus size={18} />{!collapsed && <><span>New message</span><kbd>{shortcutLabel}</kbd></>}
      </button>
      {!collapsed && <div className="search-box">
        <Search size={16} />
        <input placeholder="Search people & chats" aria-label="Search people and chats" value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button className="icon-button" aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button>}
      </div>}

      {!collapsed && searching && people.length > 0 && <>
        <div className="section-heading">PEOPLE</div>
        <div className="people-results">{people.map(person => <button key={person.id} className="conversation" onClick={() => void startConversation(person)}>
          <Avatar user={person} />
          <div className="conversation-copy">
            <div className="conversation-top"><b>{person.name}</b><span className="search-online">{person.online ? 'Online' : ''}</span></div>
            <div className="conversation-bottom"><span>@{person.username}</span></div>
          </div>
        </button>)}</div>
      </>}

      {!collapsed && filteredConversations.length > 0 && <div className="section-heading">MESSAGES</div>}
      <nav className="conversation-list" aria-label="Conversations">
        {filteredConversations.map(conversation => <button key={conversation.id} className={`conversation ${activeId === conversation.id ? 'selected' : ''}`} onClick={() => void openConversation(conversation)} title={collapsed ? conversation.user.name : undefined}>
          <Avatar user={conversation.user} />
          <div className="conversation-copy">
            <div className="conversation-top"><b>{conversation.user.name}</b><time>{formatTime(conversation.lastMessage?.createdAt ?? conversation.createdAt)}</time></div>
            <div className="conversation-bottom">
              <span>{conversation.lastMessage ? `${conversation.lastMessage.senderId === user.id ? 'You: ' : ''}${conversation.lastMessage.content}` : 'Start a conversation'}</span>
              {conversation.unread > 0 && <i className="unread" aria-label={`${conversation.unread} unread`}>{conversation.unread}</i>}
            </div>
          </div>
        </button>)}
        {!collapsed && filteredConversations.length === 0 && !searching && <div className="no-results">{query ? 'No matching chats.' : <>No conversations yet.<br />Search for someone to say hello.</>}</div>}
        {!collapsed && searching && people.length === 0 && filteredConversations.length === 0 && <div className="no-results">No people found</div>}
      </nav>

      <div className="sidebar-bottom">
        <button className="settings-link" onClick={toggleTheme} aria-label={light ? 'Switch to dark theme' : 'Switch to light theme'}>
          {light ? <Moon size={17} /> : <Sun size={17} />}{!collapsed && (light ? 'Dark appearance' : 'Light appearance')}
        </button>
        <div className="user-card">
          {!collapsed && <><Avatar user={{ ...user, online: true }} /><div className="user-copy"><b>{user.name}</b><span>@{user.username}</span></div></>}
          <button className="icon-button" title="Log out" aria-label="Log out" onClick={logout}><LogOut size={17} /></button>
        </div>
      </div>
    </aside>

    <section className={`chat-area ${mobileView === 'list' ? 'mobile-hidden' : ''}`}>
      {active ? <>
        <header className="chat-header">
          <button className="icon-button mobile-back" aria-label="Back to conversations" onClick={() => setMobileView('list')}><ArrowLeft size={20} /></button>
          <Avatar user={active.user} />
          <div className="header-person"><b>{active.user.name}</b><span><i className={active.user.online ? 'status-online' : 'status-offline'} />{typingUser ? 'Typing…' : active.user.online ? 'Active now' : 'Offline'}</span></div>
          <div className="header-actions">
            <button className="icon-button" title="Contact details" aria-label="Contact details" aria-expanded={infoOpen} onClick={() => setInfoOpen(value => !value)}>{infoOpen ? <PanelRightClose size={18} /> : <Info size={18} />}</button>
          </div>
        </header>
        <div className="message-feed" ref={feedRef}>
          <div className="messages">
            {messages.length ? messages.map((item, index) => <div key={item.id} className={`message-row ${item.senderId === user.id ? 'outgoing' : ''}`}><div className="message-content">
              {item.senderId !== user.id && index === 0 && <Avatar user={active.user} size="small" />}
              <div className="bubble-wrap">
                <div className="bubble">{item.content}</div>
                <div className="message-meta"><time>{formatTime(item.createdAt)}</time>{item.senderId === user.id && (item.readAt ? <CheckCheck size={14} className="read-check" aria-label="Read" /> : item.deliveredAt ? <CheckCheck size={14} aria-label="Delivered" /> : <Check size={14} aria-label="Sent" />)}</div>
              </div>
            </div></div>) : <div className="empty-chat"><div className="empty-icon"><MessageCircle size={23} /></div><b>It starts with a hello</b><span>Send a message to begin your conversation.</span></div>}
            {typingUser && <div className="typing-indicator"><span /><span /><span />{active.user.name.split(' ')[0]} is typing</div>}
          </div>
        </div>
        <div className="composer-area">
          <div className="composer">
            <textarea rows={1} value={message} onChange={event => updateMessage(event.target.value)} onKeyDown={onComposerKey} aria-label="Message" placeholder={`Message ${active.user.name.split(' ')[0]}…`} />
            <div className="composer-end">
              <div className="emoji-wrap">
                <button className="icon-button" title="Add emoji" aria-label="Add emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(value => !value)}><Smile size={19} /></button>
                {emojiOpen && <div className="emoji-popover">{['✨', '😊', '❤️', '👋', '🔥', '🙌', '🎉', '😂'].map(emoji => <button key={emoji} onClick={() => { updateMessage(message + emoji); setEmojiOpen(false) }}>{emoji}</button>)}</div>}
              </div>
              <button className={`send-button ${message.trim() ? 'ready' : ''}`} onClick={sendMessage} aria-label="Send message"><Send size={17} fill="currentColor" /></button>
            </div>
          </div>
          <div className="composer-hint"><span><kbd>Enter</kbd> to send</span><span><kbd>Shift Enter</kbd> for a new line</span></div>
        </div>
      </> : <div className="welcome">
        <div className="welcome-art"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="welcome-logo"><Sparkles size={30} fill="currentColor" /></div></div>
        <h1>Good conversations<br />start <em>here.</em></h1>
        <p>A quieter, more thoughtful place to stay close<br />to the people who matter.</p>
        <button className="primary-button" onClick={openNewMessage}><Plus size={17} /> Start a conversation</button>
      </div>}
    </section>

    {active && infoOpen && <ContactPanel user={active.user} onClose={() => setInfoOpen(false)} />}
    {toast && <div className="toast" role="status"><span className="toast-icon"><Info size={14} /></span>{toast}<button onClick={() => setToast('')} aria-label="Dismiss notification"><X size={15} /></button></div>}
    {newChatOpen && <NewMessageDialog query={newQuery} people={newPeople} onQueryChange={setNewQuery} onSelect={person => void startConversation(person)} onClose={closeNewMessage} />}
  </main>
}

export default App
