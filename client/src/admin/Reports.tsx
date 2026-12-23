import { useState } from 'react'
import { formatDate, formatDateTime } from '../lib/format'
import { errorText, type Request } from '../services/api'
import type { AdminReport, ReportStatus } from '../services/types'
import { ListEnd } from './ListEnd'
import { UserDialog } from './UserDialog'
import { usePages } from './usePages'

interface Props {
  request: Request
  notify: (text: string) => void
  onChanged: () => void
}

const titleOf = (report: AdminReport) => report.kind === 'bug' ? 'Bug' : `${report.reportedUser ? `@${report.reportedUser.username}` : 'Deleted account'}: ${report.reason}`

export function Reports({ request, notify, onChanged }: Props) {
  const [status, setStatus] = useState<ReportStatus>('open')
  const [openId, setOpenId] = useState('')
  const { items, reload, loadMore, ...list } = usePages<AdminReport>(request, `/admin/reports?status=${status}`, 'reports')
  const refresh = () => { reload(); onChanged() }

  const move = async (report: AdminReport, next: ReportStatus) => {
    try {
      await request(`/admin/reports/${report.id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) })
      refresh()
    } catch (problem) { notify(errorText(problem, 'The report was not changed.')) }
  }

  return <>
    <div className="admin-tools">
      <div className="filter">
        <label htmlFor="report-status">Show</label>
        <select id="report-status" value={status} onChange={event => setStatus(event.target.value as ReportStatus)}>
          <option value="open">Open</option>
          <option value="resolved">Resolved</option>
          <option value="dismissed">Dismissed</option>
        </select>
      </div>
    </div>
    <ul className="cards">
      {items.map(report => {
        const person = report.reportedUser
        return (
          <li key={report.id}>
            <div className="card-top">
              <b>{titleOf(report)}</b>
              {person?.suspendedAt && <span className="status">suspended</span>}
            </div>
            <p>{report.details || 'No details given.'}</p>
            {report.evidence.length > 0 && <div className="evidence-shown">
              <h3>The chat, shown with the reporter’s permission</h3>
              {report.evidence.map((item, index) => <blockquote key={index}>
                <b>{item.fromReporter ? 'Reporter' : person ? `@${person.username}` : 'Reported person'}</b> {item.content}
                <time>{formatDateTime(item.createdAt)}. {item.verified ? 'Confirmed: sent exactly like this.' : <span className="warn">Not confirmed. It could be changed or invented.</span>}</time>
              </blockquote>)}
            </div>}
            {report.kind === 'user' && report.evidence.length === 0 && <p>The reporter did not share the chat, or it was deleted after 90 days.</p>}
            <time>From {report.reporterUsername ? `@${report.reporterUsername}` : 'a deleted account'}, {formatDate(report.createdAt)}</time>
            <div className="card-actions">
              {report.status === 'open' ? <>
                <button className="small-button" onClick={() => void move(report, 'resolved')}>Resolve</button>
                <button className="small-button" onClick={() => void move(report, 'dismissed')}>Dismiss</button>
              </> : <button className="small-button" onClick={() => void move(report, 'open')}>Reopen</button>}
              {person && <button className="small-button" onClick={() => setOpenId(person.id)}>Suspend, delete or view @{person.username}</button>}
            </div>
          </li>
        )
      })}
    </ul>
    <ListEnd {...list} empty={items.length ? '' : `No ${status} reports.`} onMore={loadMore} />
    {openId && <UserDialog userId={openId} request={request} notify={notify} onChanged={refresh} onClose={() => setOpenId('')} />}
  </>
}
