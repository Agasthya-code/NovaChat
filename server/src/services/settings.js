import { SiteSettings } from '../models/SiteSettings.js'

const DEFAULTS = { signupsOpen: true, paused: false, announcement: '' }
const FRESH_FOR = 10_000

// Every request needs these, so they are kept in memory for a few seconds.
// The limit matters while Render replaces the server: for a moment two of them run.
let cached
let cachedAt = 0

const remember = settings => {
  cached = { signupsOpen: settings.signupsOpen, paused: settings.paused, announcement: settings.announcement }
  cachedAt = Date.now()
  return cached
}

export async function getSettings() {
  if (cached && Date.now() - cachedAt < FRESH_FOR) return cached
  return remember({ ...DEFAULTS, ...await SiteSettings.findById('site').lean() })
}

export async function updateSettings(changes) {
  return remember(await SiteSettings.findOneAndUpdate({ _id: 'site' }, { $set: changes }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }).lean())
}
