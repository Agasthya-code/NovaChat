import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/api'
import type { SiteSettings } from '../services/types'

const CHECK_EVERY = 60_000
const CHECK_WHILE_PAUSED = 10_000 // so the website opens again soon after the pause ends

/** What the owner set for the whole website. Open chats hear about a change at once; the timer is for everyone else. */
export function useSite() {
  const [site, setSite] = useState<SiteSettings>({ signupsOpen: true, paused: false, announcement: '' })

  const refreshSite = useCallback(() => {
    // Without an answer the last known settings stay. The other screens explain a lost connection.
    api<{ site: SiteSettings }>('/site').then(result => setSite(result.site)).catch(() => {})
  }, [])

  useEffect(refreshSite, [refreshSite])
  useEffect(() => {
    const timer = window.setInterval(refreshSite, site.paused ? CHECK_WHILE_PAUSED : CHECK_EVERY)
    return () => window.clearInterval(timer)
  }, [refreshSite, site.paused])

  return { site, setSite }
}
