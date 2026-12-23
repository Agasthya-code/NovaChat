import { useLayoutEffect, useRef } from 'react'
import { Check, CheckCheck, MessageCircle } from 'lucide-react'
import type { Message, User } from '../services/types'
import { formatTime } from '../lib/format'
import { Avatar } from './Avatar'

interface Props {
  messages: Message[]
  me: User
  peer: User
  typing: boolean
  status: 'loading' | 'ready' | 'error'
  hasOlder: boolean
  loadingOlder: boolean
  onLoadOlder: () => void
  onRetry: () => void
}

export function MessageFeed({ messages, me, peer, typing, status, hasOlder, loadingOlder, onLoadOlder, onRetry }: Props) {
  const feedRef = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const previous = useRef({ firstId: '', lastId: '', height: 0 })

  // Runs after React changes the page but before the browser paints it, so the reader sees no jump.
  useLayoutEffect(() => {
    const feed = feedRef.current
    if (!feed) return
    const firstId = messages[0]?.id ?? ''
    const last = messages.at(-1)
    const lastId = last?.id ?? ''
    const before = previous.current
    if (lastId !== before.lastId && (atBottom.current || last?.senderId === me.id)) feed.scrollTop = feed.scrollHeight
    else if (before.firstId && firstId !== before.firstId) feed.scrollTop += feed.scrollHeight - before.height
    else if (typing && atBottom.current) feed.scrollTop = feed.scrollHeight
    previous.current = { firstId, lastId, height: feed.scrollHeight }
  }, [messages, typing, me.id])

  const onScroll = () => {
    const feed = feedRef.current
    if (feed) atBottom.current = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80
  }

  return (
    <div className="message-feed" ref={feedRef} onScroll={onScroll}>
      <div className="messages">
        {hasOlder && <button className="load-older" onClick={onLoadOlder} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Load older messages'}</button>}

        {messages.map((item, index) => {
          const mine = item.senderId === me.id
          return (
            <div key={item.id} className={`message-row ${mine ? 'outgoing' : ''}`}>
              <div className="message-content">
                {!mine && index === 0 && <Avatar user={peer} size="small" />}
                <div className="bubble-wrap">
                  <div className="bubble">{item.content}</div>
                  <div className="message-meta">
                    <time>{formatTime(item.createdAt)}</time>
                    {mine && (item.readAt ? <CheckCheck size={14} className="read-check" aria-label="Read" />
                      : item.deliveredAt ? <CheckCheck size={14} aria-label="Delivered" />
                        : <Check size={14} aria-label="Sent" />)}
                  </div>
                </div>
              </div>
            </div>
          )
        })}

        {messages.length === 0 && status === 'loading' && <div className="empty-chat" role="status">Loading messages…</div>}
        {messages.length === 0 && status === 'error' && (
          <div className="empty-chat"><b>Messages did not load</b><button className="load-older" onClick={onRetry}>Try again</button></div>
        )}
        {messages.length === 0 && status === 'ready' && (
          <div className="empty-chat">
            <div className="empty-icon"><MessageCircle size={23} /></div>
            <b>It starts with a hello</b>
            <span>Send a message to begin your conversation.</span>
          </div>
        )}
        {typing && <div className="typing-indicator"><span /><span /><span />{peer.name.split(' ')[0]} is typing</div>}
      </div>
    </div>
  )
}
