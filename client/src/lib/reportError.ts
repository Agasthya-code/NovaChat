import { api, ApiError } from '../services/api'

const MAX_PER_VISIT = 10
let sent = 0
const seen = new Set<string>()

/**
 * Sends a mistake in the app to the owner's error list. It holds the technical text and the place
 * in the code. The server removes anything that looks like a name, an email or a message.
 */
export function reportError(reason: unknown, place: string) {
  if (reason instanceof ApiError) return // the person already sees this, and the server files its own errors
  const error = reason instanceof Error ? reason : new Error(String(reason))
  const key = `${error.name}${error.message}${place}`
  if (sent >= MAX_PER_VISIT || seen.has(key)) return
  sent++
  seen.add(key)
  void api('/errors', undefined, {
    method: 'POST',
    body: JSON.stringify({ name: error.name, message: error.message.slice(0, 500) || 'No text', stack: error.stack?.slice(0, 4000), place, version: __APP_VERSION__ }),
  }).catch(() => {}) // a problem with reporting must not become another report
}

/** Catches mistakes that no other code handled. */
export function watchForErrors(place: string) {
  window.addEventListener('error', event => {
    // Without an error object it comes from a browser extension or another website.
    if (event.error) reportError(event.error, place)
  })
  window.addEventListener('unhandledrejection', event => reportError(event.reason, place))
}
