import { createHash } from 'node:crypto'
import { ErrorGroup } from '../models/ErrorGroup.js'

const MAX_GROUPS = 500
export const serverVersion = (process.env.RENDER_GIT_COMMIT ?? '').slice(0, 7) || 'local'

/**
 * Removes what could be private. Error texts often quote the value that caused them, and that
 * can be an email, a username or a piece of a message. Short code names in 'quotes' stay.
 */
export function cleanErrorText(text) {
  return String(text ?? '')
    .replace(/"[^"]*("|$)|`[^`]*(`|$)|“[^”]*(”|$)/g, '"…"')
    .replace(/'([^']*)('|$)/g, (whole, inside) => /^[\w.$-]{1,40}$/.test(inside) ? whole : "'…'")
    .replace(/[^\s@]+@[^\s@]+/g, '…@…')
    .replace(/\beyJ[\w.-]+/g, '…')
    .replace(/([?#])\S+/g, '$1…')
}

/** Keeps the lines that say where in the code it happened. The first line repeats the message, so it goes. */
const cleanStack = stack => String(stack ?? '').split('\n').map(line => line.trim())
  .filter(line => /^at |^[\w$.<>/]*@/.test(line)).slice(0, 12)
  .map(line => line.replace(/[?#][^\s:)]*/g, '').slice(0, 200)).join('\n')

/** Files one error under its bug. Never throws, because reporting a problem must not cause another. */
export async function recordError({ source, name = 'Error', message, stack, place = '', browser = '', version = serverVersion }) {
  try {
    const text = `${cleanErrorText(name).slice(0, 60)}: ${cleanErrorText(message).slice(0, 300)}`
    const frames = cleanStack(stack)
    // Numbers differ from one time to the next, so they do not make it a different bug.
    const id = createHash('sha256').update([source, text.replace(/\d+/g, '0'), frames.split('\n')[0].replace(/:\d+/g, '')].join('\n')).digest('hex').slice(0, 24)
    const now = new Date()
    const latest = { place: cleanErrorText(place).slice(0, 120), browser: browser.slice(0, 60), version: version.slice(0, 20), stack: frames, lastSeenAt: now }
    const known = await ErrorGroup.findOneAndUpdate({ _id: id }, { $set: latest, $inc: { count: 1 } }).lean()
    if (known) {
      if (known.status === 'fixed') await ErrorGroup.updateOne({ _id: id }, { status: 'open', cameBack: true })
      return
    }
    if (await ErrorGroup.estimatedDocumentCount() >= MAX_GROUPS) return
    await ErrorGroup.updateOne({ _id: id }, { $set: latest, $inc: { count: 1 }, $setOnInsert: { source, message: text, status: 'open', firstSeenAt: now } }, { upsert: true, setDefaultsOnInsert: true })
  } catch (error) { console.error('[NovaChat] An error could not be recorded:', error.message) }
}

/** For errors on the server itself: writes them to the log and files them. */
export function reportServerError(place, error) {
  console.error(`[NovaChat] ${place} failed:`, error)
  void recordError({ source: 'server', name: error?.name, message: error?.message ?? error, stack: error?.stack, place })
}
