/**
 * Allows `limit` actions per `windowMs` for each key, for example each user id.
 * Kept in memory, so it covers one running server.
 */
export function createSpeedLimit({ limit, windowMs }) {
  const recent = new Map()

  setInterval(() => {
    const cutoff = Date.now() - windowMs
    for (const [key, times] of recent) if (times.at(-1) <= cutoff) recent.delete(key)
  }, 60_000).unref()

  return key => {
    const now = Date.now()
    const times = (recent.get(key) ?? []).filter(time => time > now - windowMs)
    const allowed = times.length < limit
    if (allowed) times.push(now)
    if (times.length) recent.set(key, times)
    return allowed
  }
}
