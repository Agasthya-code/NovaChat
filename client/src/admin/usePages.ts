import { useCallback, useEffect, useState } from 'react'
import { errorText, type Request } from '../services/api'

/** Loads a list page by page. A new address starts again from the first page. */
export function usePages<T extends { id: string }>(request: Request, path: string, key: string) {
  const [state, setState] = useState<{ path: string; items: T[]; page: number; hasMore: boolean; error: string }>()

  const load = useCallback((page: number, cancelled: () => boolean = () => false) => request<Record<string, unknown>>(`${path}${path.includes('?') ? '&' : '?'}page=${page}`).then(result => {
    if (cancelled()) return
    const items = result[key] as T[]
    setState(prev => {
      const kept = page > 0 && prev?.path === path ? prev.items.filter(old => !items.some(item => item.id === old.id)) : []
      return { path, items: [...kept, ...items], page, hasMore: Boolean(result.hasMore), error: '' }
    })
  }).catch(problem => { if (!cancelled()) setState({ path, items: [], page: 0, hasMore: false, error: errorText(problem, 'Could not load this list.') }) }), [request, path, key])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => { void load(0, () => cancelled) }, 200)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [load])

  const current = state?.path === path ? state : undefined
  return {
    items: current?.items ?? [],
    loading: !current,
    error: current?.error ?? '',
    hasMore: current?.hasMore ?? false,
    loadMore: () => void load((current?.page ?? 0) + 1),
    reload: () => void load(0),
  }
}
