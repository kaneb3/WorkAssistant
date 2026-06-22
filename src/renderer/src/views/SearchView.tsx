import React, { useEffect, useState } from 'react'
import type { SearchResults } from '../../../shared/types'
import { useStore } from '../store'
import TaskRow from '../components/TaskRow'
import { formatDateTime } from '../dates'

export default function SearchView({ query }: { query: string }): React.JSX.Element {
  const { tasks } = useStore()
  const [results, setResults] = useState<SearchResults | null>(null)

  useEffect(() => {
    if (!query.trim()) {
      setResults(null)
      return
    }
    void window.api.searchAll(query.trim()).then(setResults)
  }, [query, tasks])

  if (!query.trim()) return <div className="empty">Type a search above and press Enter.</div>
  if (!results) return <div className="empty">Searching…</div>

  const total = results.tasks.length + results.emails.length

  return (
    <div>
      <div className="faint" style={{ marginBottom: 14 }}>
        {total} result{total === 1 ? '' : 's'} for “{query}”
      </div>

      {results.tasks.length > 0 && (
        <div className="search-section card">
          <h3>Tasks</h3>
          {results.tasks.map((t) => (
            <TaskRow key={t.id} task={t} showList />
          ))}
        </div>
      )}

      {results.emails.length > 0 && (
        <div className="search-section card">
          <h3>Emails</h3>
          {results.emails.map((e) => (
            <div key={e.id} className="search-hit">
              <b>{e.subject || '(no subject)'}</b>
              <div className="faint">
                {e.sender} · {formatDateTime(e.received_at)}
              </div>
            </div>
          ))}
        </div>
      )}

      {total === 0 && <div className="empty">No matches found.</div>}
    </div>
  )
}
