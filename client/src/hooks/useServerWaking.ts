import { useEffect, useState } from 'react'
import { api } from '../services/api'

/**
 * Free hosting puts the server to sleep when nobody uses it. This wakes it as soon as the page
 * opens, and returns true while it has not answered for more than three seconds.
 */
export function useServerWaking() {
  const [waking, setWaking] = useState(false)

  useEffect(() => {
    let cancelled = false
    let retry: number | undefined
    const slow = window.setTimeout(() => setWaking(true), 3000)
    const knock = () => {
      api('/health').then(() => {
        if (cancelled) return
        window.clearTimeout(slow)
        setWaking(false)
      }).catch(() => { if (!cancelled) retry = window.setTimeout(knock, 3000) })
    }
    knock()
    return () => { cancelled = true; window.clearTimeout(slow); window.clearTimeout(retry) }
  }, [])

  return waking
}
