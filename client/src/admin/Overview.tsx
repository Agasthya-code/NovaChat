import { Stat } from '../components/Stat'
import { formatDateTime, formatDuration, formatSize } from '../lib/format'
import type { AdminOverview } from '../services/types'
import type { Section } from './AdminPage'
import { DayChart } from './DayChart'
import { MapLink } from './MapLink'

export type Period = '14' | '30'

interface Props {
  overview?: AdminOverview
  error: string
  period: Period
  onPeriodChange: (period: Period) => void
  onOpen: (section: Section) => void
}

export function Overview({ overview, error, period, onPeriodChange, onOpen }: Props) {
  const stats = overview?.stats
  const days = overview?.days ?? []
  const series = (key: 'signUps' | 'people' | 'minutes' | 'messages') => days.map(day => ({ date: day.date, value: day[key] }))
  const total = (key: 'signUps' | 'minutes' | 'messages') => days.reduce((sum, day) => sum + day[key], 0)
  const count = (value: number) => value.toLocaleString('en')

  return <>
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="stats admin-stats">
      <Stat label="Users" value={stats?.total} />
      <Stat label="Online now" value={stats?.online} />
      <Stat label="New in 7 days" value={stats?.newThisWeek} />
      <Stat label="Suspended" value={stats?.suspended} />
    </div>
    <section className="panel">
      <h2>Needs your attention</h2>
      {!stats ? <p>Loading…</p> : !stats.openReports && !stats.openErrors ? <p>Nothing. No open reports and no open errors.</p> : <div className="card-actions">
        {stats.openReports > 0 && <button className="small-button" onClick={() => onOpen('reports')}>Open reports: {count(stats.openReports)}</button>}
        {stats.openErrors > 0 && <button className="small-button danger" onClick={() => onOpen('errors')}>Open errors: {count(stats.openErrors)}</button>}
      </div>}
    </section>
    <div className="filter">
      <label htmlFor="period">Period</label>
      <select id="period" value={period} onChange={event => onPeriodChange(event.target.value as Period)}>
        <option value="14">Last 14 days</option>
        <option value="30">Last 30 days</option>
      </select>
    </div>
    {days.length > 0 && <div className="charts">
      <DayChart title="New accounts" days={series('signUps')} unit={['new account', 'new accounts']} summary={`${count(total('signUps'))} in this period`} />
      <DayChart title="People who used NovaChat" days={series('people')} unit={['person', 'people']} summary={`Most on one day: ${count(Math.max(...days.map(day => day.people)))}`} />
      <DayChart title="Time in the app" days={series('minutes')} unit={['minute', 'minutes']} summary={`${formatDuration(total('minutes') * 60)} by everyone together`} />
      <DayChart title="Messages sent" days={series('messages')} unit={['message', 'messages']} summary={`${count(total('messages'))} in this period`} />
    </div>}
    <section className="panel">
      <h2>Where people are</h2>
      {overview?.areas.length ? <>
        <p>Only people who chose to share it, rounded to about 11 km.</p>
        <ul className="areas">{overview.areas.map(area => <li key={`${area.latitude},${area.longitude}`}><MapLink {...area} /><span>{area.people === 1 ? '1 person' : `${count(area.people)} people`}</span></li>)}</ul>
      </> : <p>Nobody shares their approximate area yet. People can switch it on under “Your account”.</p>}
    </section>
    <section className="panel">
      <h2>Server</h2>
      <dl className="facts">
        <dt>Running since</dt><dd>{overview ? formatDateTime(overview.server.startedAt) : '–'}</dd>
        <dt>NovaChat data</dt><dd>{overview?.server.databaseBytes == null ? '–' : formatSize(overview.server.databaseBytes)}</dd>
      </dl>
      <p>MongoDB Atlas Free holds 512 MB, shared by everything in the same cluster.</p>
    </section>
  </>
}
