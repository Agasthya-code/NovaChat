interface Props {
  loading: boolean
  error: string
  /** Shown when the list has nothing in it. */
  empty: string
  hasMore: boolean
  onMore: () => void
}

/** What stands below a list: loading, a problem, "Show more", or nothing. */
export function ListEnd({ loading, error, empty, hasMore, onMore }: Props) {
  if (loading) return <div className="no-results" role="status">Loading…</div>
  if (error) return <div className="form-error" role="alert">{error}</div>
  if (hasMore) return <button className="load-older centered" onClick={onMore}>Show more</button>
  return empty ? <div className="no-results">{empty}</div> : null
}
