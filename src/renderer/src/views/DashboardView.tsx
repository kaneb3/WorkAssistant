import React from 'react'
import { useStore } from '../store'
import TaskRow from '../components/TaskRow'
import { isOverdue, isToday, todayISO, addDays } from '../dates'

export default function DashboardView(): React.JSX.Element {
  const { tasks } = useStore()

  const open = tasks.filter((t) => t.status === 'open' && t.parent_task_id === null)
  const done = tasks.filter((t) => t.status === 'done' && t.parent_task_id === null)
  const overdue = open.filter((t) => isOverdue(t.due_date))
  const today = open.filter((t) => isToday(t.due_date))
  const upcoming = open.filter(
    (t) => t.due_date && t.due_date > todayISO() && t.due_date <= addDays(todayISO(), 7)
  )
  const noDate = open.filter((t) => !t.due_date)

  const emailLinked = tasks.filter((t) => t.source_type === 'email').length

  return (
    <div className="dash-wrap">
      <div className="stat-row">
        <div className="stat">
          <div className="num" style={{ color: overdue.length > 0 ? 'var(--red)' : undefined }}>
            {overdue.length}
          </div>
          <div className="label">Overdue</div>
        </div>
        <div className="stat">
          <div className="num">{today.length}</div>
          <div className="label">Due today</div>
        </div>
        <div className="stat">
          <div className="num">{open.length}</div>
          <div className="label">Open tasks</div>
        </div>
        <div className="stat">
          <div className="num">{done.length}</div>
          <div className="label">Completed</div>
        </div>
        <div className="stat">
          <div className="num">{noDate.length}</div>
          <div className="label">No due date</div>
        </div>
        <div className="stat">
          <div className="num">{emailLinked}</div>
          <div className="label">Email linked</div>
        </div>
      </div>

      <div className="dash-grid">
        <div className="card dash-panel">
          <h3>Overdue</h3>
          {overdue.length === 0 && <div className="empty">Nothing overdue.</div>}
          {overdue.map((t) => (
            <TaskRow key={t.id} task={t} showList />
          ))}
        </div>

        <div className="card dash-panel">
          <h3>Today</h3>
          {today.length === 0 && <div className="empty">Nothing due today.</div>}
          {today.map((t) => (
            <TaskRow key={t.id} task={t} showList />
          ))}
        </div>

        <div className="card wide dash-panel">
          <h3>Next 7 days</h3>
          {upcoming.length === 0 && <div className="empty">Nothing scheduled this week.</div>}
          {upcoming.map((t) => (
            <TaskRow key={t.id} task={t} showList />
          ))}
        </div>
      </div>
    </div>
  )
}
