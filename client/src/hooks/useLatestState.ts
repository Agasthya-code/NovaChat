import { useCallback, useRef, useState, type RefObject } from 'react'

/**
 * Like useState, plus a ref that always holds the newest value. Socket events can
 * arrive several at a time, before React has drawn the page again, so each one
 * must build on the result of the one before.
 */
export function useLatestState<T>(initial: T) {
  const [value, setValue] = useState(initial)
  const latest = useRef(value)
  const update = useCallback((change: (current: T) => T) => {
    latest.current = change(latest.current)
    setValue(latest.current)
  }, [])
  return [value, update, latest as Readonly<RefObject<T>>] as const
}
