import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Info, LogOut, Moon, PanelRightClose, Plus, Search, Send, Smile, Sparkles, Sun, UserPlus, X } from 'lucide-react'
import { useChat } from '../hooks/useChat'
import { TEAM_EXPLAINED } from '../lib/brand'
import { contactLabel } from '../lib/contact'
import { formatTime } from '../lib/format'
import type { Theme } from '../lib/theme'
import { api, errorText, isInvalidSession, type Request } from '../services/api'
import type { AuthResponse, SiteSettings, User } from '../services/types'
import { AccountDialog, type AccountTab } from './AccountDialog'
import { Avatar } from './Avatar'
import { ChatRequests } from './ChatRequests'
import { ContactPanel } from './ContactPanel'
import { MessageFeed } from './MessageFeed'
import { NewMessageDialog } from './NewMessageDialog'
import { PersonRow } from './PersonRow'
import { ReportDialog } from './ReportDialog'

const shortcutLabel = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K'

const ASKED_KEY = 'novachat-asked-location'

interface Props {
  token: string
  user: User
  theme: Theme
  toggleTheme: () => void
  notify: (text: string) => void
  onUserChange: (user: User) => void
  onNewSession: (data: AuthResponse) => void
  onLogout: () => void
  onInvalidSession: (message?: string) => void
  onSiteChange: (site: SiteSettings) => void
}

/** The signed-in screen. It is removed on logout, which also clears all chat data from memory. */
export function ChatApp({ token, user, theme, toggleTheme, notify, onUserChange, onNewSession, onLogout, onInvalidSession, onSiteChange }: Props) {
  const {
    conversations, requests, active, messages, allActiveMessages, loading, hasOlder, typing, connected, draft, stats, keepMode,
    setDraft, send, loadOlder, openConversation, contact, acceptRequest, closeChat, setKeepMode, clearMessages,
  } = useChat({ token, user, notify, onInvalidSession, onSiteChange })
  const light = theme === 'light'
  const [query, setQuery] = useState('')
  const [people, setPeople] = useState<User[]>([])
  const [infoOpen, setInfoOpen] = useState(() => window.matchMedia('(min-width: 1051px)').matches)
  const [collapsed, setCollapsed] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [dialog, setDialog] = useState<'new-message' | 'account' | 'report-bug' | 'report-user' | null>(null)
  const closeDialog = () => setDialog(null)
  const [accountTab, setAccountTab] = useState<AccountTab>('dashboard')
  const openAccount = (tab: AccountTab) => { setAccountTab(tab); setDialog('account') }
  // Asked once on this device. Nothing is shared by this question: the switch in "Privacy" does that.
  const [askLocation, setAskLocation] = useState(() => !user.sharesLocation && !localStorage.getItem(ASKED_KEY))
  const answerLocation = () => { localStorage.setItem(ASKED_KEY, 'yes'); setAskLocation(false) }
  const [newQuery, setNewQuery] = useState('')
  const [newPeople, setNewPeople] = useState<User[]>([])
  const filteredConversations = useMemo(() => conversations.filter(conversation => `${conversation.user.name} ${conversation.user.username} ${conversation.lastMessage?.content ?? ''}`.toLowerCase().includes(query.toLowerCase())), [conversations, query])

  const openNewMessage = useCallback(() => { setNewQuery(''); setNewPeople([]); setDialog('new-message') }, [])

  const request: Request = useCallback(async <T,>(path: string, options?: RequestInit) => {
    try { return await api<T>(path, token, options) }
    catch (reason) {
      if (isInvalidSession(reason)) onInvalidSession(errorText(reason, ''))
      throw reason
    }
  }, [token, onInvalidSession])

  // Ctrl+K (or Cmd+K on a Mac) opens "New chat" from anywhere in the app.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault() // otherwise some browsers jump to their own search bar
        openNewMessage()
      } else if (event.key === 'Escape') setEmojiOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openNewMessage])

  /** Waits for a pause in typing, then searches. Returns a function that cancels it. */
  const searchUsers = useCallback((search: string, setResults: (users: User[]) => void) => {
    let cancelled = false
    const text = search.trim()
    const timer = window.setTimeout(async () => {
      if (text.length < 2) return setResults([])
      try {
        const result = await request<{ users: User[] }>(`/users/search?q=${encodeURIComponent(text)}`)
        if (!cancelled) setResults(result.users)
      } catch (reason) {
        if (!cancelled && !isInvalidSession(reason)) notify(errorText(reason, 'User search failed.'))
      }
    }, 250)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [request, notify])

  useEffect(() => searchUsers(query, setPeople), [query, searchUsers])
  useEffect(() => searchUsers(newQuery, setNewPeople), [newQuery, searchUsers])

  const actionFor = (person: User) => contactLabel(person.id, [...conversations, ...requests])
  const received = requests.filter(item => !item.requestedByMe).length

  const choosePerson = async (person: User) => {
    if (await contact(person)) { closeDialog(); setQuery('') }
  }

  const onComposerKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While an input method (for example Hindi or Japanese) is composing, Enter picks a word.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send() }
  }

  const searching = query.trim().length >= 2

  return <main className="app-shell">
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${active ? 'mobile-hidden' : ''}`}>
      <div className="brand">
        <button className="brand-home" title="Show welcome screen" onClick={() => openConversation(null)}>
          <span className="brand-mark"><Sparkles size={17} fill="currentColor" /></span>
          {!collapsed && <span className="brand-name">nova<span>chat</span></span>}
        </button>
        {!collapsed && <button className="icon-button collapse-btn" aria-label="Collapse sidebar" onClick={() => setCollapsed(true)}><ChevronLeft size={17} /></button>}
      </div>
      {collapsed && <button className="icon-button expand-btn" aria-label="Expand sidebar" onClick={() => setCollapsed(false)}><ChevronRight size={17} /></button>}
      <button className="new-chat" onClick={openNewMessage} aria-label="New chat" title={`New chat (${shortcutLabel})`}>
        <Plus size={18} />{!collapsed && <><span>New chat</span><kbd>{shortcutLabel}</kbd></>}
      </button>
      {!collapsed && <div className="search-box">
        <Search size={16} />
        <input placeholder="Search people & chats" aria-label="Search people and chats" value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button className="icon-button" aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button>}
      </div>}

      {!collapsed && searching && people.length > 0 && <>
        <div className="section-heading">PEOPLE</div>
        <div className="people-results">{people.map(person => <PersonRow key={person.id} person={person} action={actionFor(person)} onSelect={() => void choosePerson(person)} />)}</div>
      </>}

      {collapsed && received > 0 && <button className="icon-button requests-badge" onClick={() => setCollapsed(false)} aria-label={`${received} chat requests`} title="Chat requests"><UserPlus size={18} /><i className="unread">{received}</i></button>}
      {!collapsed && !searching && <ChatRequests requests={requests} onAccept={id => void acceptRequest(id)} onClose={id => void closeChat(id)} />}

      {!collapsed && filteredConversations.length > 0 && <div className="section-heading">MESSAGES</div>}
      <nav className="conversation-list" aria-label="Conversations">
        {filteredConversations.map(conversation => <button key={conversation.id} className={`conversation ${active?.id === conversation.id ? 'selected' : ''}`} onClick={() => openConversation(conversation.id)} title={collapsed ? conversation.user.name : undefined}>
          <Avatar user={conversation.user} />
          <div className="conversation-copy">
            <div className="conversation-top"><b>{conversation.user.name}</b><time>{formatTime(conversation.lastMessage?.createdAt ?? conversation.createdAt)}</time></div>
            <div className="conversation-bottom">
              <span>{conversation.lastMessage ? `${conversation.lastMessage.senderId === user.id ? 'You: ' : ''}${conversation.lastMessage.content}` : 'Say hello'}</span>
              {conversation.unread > 0 && <i className="unread" aria-label={`${conversation.unread} unread`}>{conversation.unread}</i>}
            </div>
          </div>
        </button>)}
        {!collapsed && filteredConversations.length === 0 && !searching && requests.length === 0 && <div className="no-results">{query ? 'No matching chats.' : <>No conversations yet.<br />Search for someone and send a request.</>}</div>}
        {!collapsed && searching && people.length === 0 && filteredConversations.length === 0 && <div className="no-results">No people found</div>}
      </nav>

      <div className="sidebar-bottom">
        <button className="settings-link" onClick={toggleTheme} aria-label={light ? 'Switch to dark theme' : 'Switch to light theme'}>
          {light ? <Moon size={17} /> : <Sun size={17} />}{!collapsed && (light ? 'Dark appearance' : 'Light appearance')}
        </button>
        <div className="user-card">
          <button className="user-button" onClick={() => openAccount('dashboard')} title="Your account" aria-label="Your account">
            <Avatar user={{ ...user, online: true }} />
            {!collapsed && <span className="user-copy"><b>{user.name}</b><span>@{user.username}</span></span>}
          </button>
          <button className="icon-button" title="Log out" aria-label="Log out" onClick={onLogout}><LogOut size={17} /></button>
        </div>
      </div>
    </aside>

    <section className={`chat-area ${!active ? 'mobile-hidden' : ''}`}>
      {active ? <>
        <header className="chat-header">
          <button className="icon-button mobile-back" aria-label="Back to conversations" onClick={() => openConversation(null)}><ArrowLeft size={20} /></button>
          <Avatar user={active.user} />
          <div className="header-person"><b>{active.user.name}</b><span><i className={active.user.online ? 'status-online' : 'status-offline'} />{typing ? 'Typing…' : active.status === 'closed' ? 'Chat ended' : active.user.online ? 'Active now' : 'Offline'}</span></div>
          <div className="header-actions">
            <button className="icon-button" title="Contact details" aria-label="Contact details" aria-expanded={infoOpen} onClick={() => setInfoOpen(value => !value)}>{infoOpen ? <PanelRightClose size={18} /> : <Info size={18} />}</button>
          </div>
        </header>
        <MessageFeed key={active.id} messages={messages} me={user} chat={active} typing={typing} loading={loading} hasOlder={hasOlder} onLoadOlder={loadOlder} />
        {active.status === 'closed' ? <div className="chat-ended">
          <span>This chat has ended. The messages above are only on this device.</span>
          <button className="load-older" onClick={() => void contact(active.user)}>Send a new request</button>
        </div> : <div className="composer-area">
          <div className="composer">
            <textarea rows={1} value={draft} maxLength={4000} onChange={event => setDraft(event.target.value)} onKeyDown={onComposerKey} aria-label="Message" placeholder={`Message ${active.user.name.split(' ')[0]}…`} />
            <div className="composer-end">
              <div className="emoji-wrap">
                <button className="icon-button" title="Add emoji" aria-label="Add emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(value => !value)}><Smile size={19} /></button>
                {emojiOpen && <div className="emoji-popover">{['✨', '😊', '❤️', '👋', '🔥', '🙌', '🎉', '😂'].map(emoji => <button key={emoji} onClick={() => { setDraft(draft + emoji); setEmojiOpen(false) }}>{emoji}</button>)}</div>}
              </div>
              <button className={`send-button ${draft.trim() ? 'ready' : ''}`} onClick={send} aria-label="Send message"><Send size={17} fill="currentColor" /></button>
            </div>
          </div>
          <div className="composer-hint"><span><kbd>Enter</kbd> to send</span><span><kbd>Shift Enter</kbd> for a new line</span></div>
        </div>}
      </> : <div className="welcome">
        <div className="welcome-art"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="welcome-logo"><Sparkles size={30} fill="currentColor" /></div></div>
        <h1>Good conversations<br />start <em>here.</em></h1>
        <p>A quieter, more thoughtful place to stay close<br />to the people who matter.</p>
        <button className="primary-button" onClick={openNewMessage}><Plus size={17} /> Start a conversation</button>
        {askLocation && <div className="ask">
          <p>Would you share your approximate area with {TEAM_EXPLAINED}? It helps to improve the app. It is your choice.</p>
          <button className="small-button" onClick={() => { answerLocation(); openAccount('privacy') }}>Tell me more</button>
          <button className="small-button" onClick={answerLocation}>No, thanks</button>
        </div>}
      </div>}
    </section>

    {active && infoOpen && <ContactPanel chat={active} onClear={() => void clearMessages(active.id)} onEnd={() => void closeChat(active.id)} onReport={() => setDialog('report-user')} onClose={() => setInfoOpen(false)} />}
    {!connected && <div className="connection-notice" role="status">Reconnecting to NovaChat…</div>}
    {dialog === 'new-message' && <NewMessageDialog query={newQuery} people={newPeople} actionFor={actionFor} onQueryChange={setNewQuery} onSelect={person => void choosePerson(person)} onClose={closeDialog} />}
    {dialog === 'account' && <AccountDialog startTab={accountTab} user={user} stats={stats} keepMode={keepMode} onKeepModeChange={mode => void setKeepMode(mode)} onClearChats={() => void clearMessages()} request={request} notify={notify} onUserChange={onUserChange} onNewSession={onNewSession} onReportBug={() => setDialog('report-bug')} onClose={closeDialog} />}
    {dialog === 'report-bug' && <ReportDialog request={request} onSent={() => { notify('Thank you. Your report was sent.'); openAccount('dashboard') }} onClose={closeDialog} />}
    {dialog === 'report-user' && active && <ReportDialog person={active.user} messages={allActiveMessages} request={request} onSent={() => { notify('Thank you. Your report was sent.'); closeDialog() }} onClose={closeDialog} />}
  </main>
}
