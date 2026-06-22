import React, { useMemo, useState } from 'react'
import type { Task } from '../../../shared/types'
import { useStore } from '../store'
import TaskRow from '../components/TaskRow'
import { addDays, isOverdue, isToday, todayISO } from '../dates'

const LIST_COLORS = ['#6c8cff', '#4ade80', '#fbbf24', '#f87171', '#c084fc', '#22d3ee', '#fb923c']

const labelList = (labels: string): string[] =>
  labels
    .split(',')
    .map((label) => label.trim())
    .filter(Boolean)

function groupTasks(items: Task[], mode: 'none' | 'due' | 'priority' | 'label'): { label: string; tasks: Task[] }[] {
  if (mode === 'none') return [{ label: 'All tasks', tasks: items }]

  const groups = new Map<string, Task[]>()
  const push = (key: string, task: Task): void => {
    const list = groups.get(key) ?? []
    list.push(task)
    groups.set(key, list)
  }

  for (const task of items) {
    if (mode === 'priority') {
      push(task.priority === 'none' ? 'No priority' : `${task.priority[0].toUpperCase()}${task.priority.slice(1)} priority`, task)
      continue
    }
    if (mode === 'due') {
      if (!task.due_date) push('No due date', task)
      else if (isOverdue(task.due_date)) push('Overdue', task)
      else if (isToday(task.due_date)) push('Due today', task)
      else push('Upcoming', task)
      continue
    }
    const labels = labelList(task.labels)
    if (labels.length === 0) {
      push('No label', task)
      continue
    }
    for (const label of labels) push(`#${label}`, task)
  }

  return [...groups.entries()].map(([label, grouped]) => ({ label, tasks: grouped }))
}

export default function ListsView(): React.JSX.Element {
  const { lists, tasks, refreshLists, refreshTasks, toast } = useStore()
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [newListName, setNewListName] = useState('')
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [newTaskDueDate, setNewTaskDueDate] = useState('')
  const [newTaskLabels, setNewTaskLabels] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [dueFilter, setDueFilter] = useState<'all' | 'overdue' | 'today' | 'week' | 'none'>('all')
  const [groupBy, setGroupBy] = useState<'none' | 'due' | 'priority' | 'label'>('none')

  const selected = lists.find((l) => l.id === selectedId) ?? lists[0]

  const { openTasks, doneTasks, childrenOf } = useMemo(() => {
    const inList = tasks.filter((t) => t.list_id === selected?.id && t.source_type !== 'meeting')
    const top = inList.filter((t) => t.parent_task_id === null)
    const children = new Map<number, typeof tasks>()
    for (const t of inList) {
      if (t.parent_task_id !== null) {
        const arr = children.get(t.parent_task_id) ?? []
        arr.push(t)
        children.set(t.parent_task_id, arr)
      }
    }
    return {
      openTasks: top.filter((t) => t.status === 'open'),
      doneTasks: top.filter((t) => t.status === 'done'),
      childrenOf: (id: number) => children.get(id) ?? []
    }
  }, [tasks, selected])

  const filteredOpenTasks = useMemo(() => {
    return openTasks.filter((task) => {
      if (dueFilter === 'all') return true
      if (dueFilter === 'none') return !task.due_date
      if (!task.due_date) return false
      if (dueFilter === 'overdue') return isOverdue(task.due_date)
      if (dueFilter === 'today') return isToday(task.due_date)
      return task.due_date > todayISO() && task.due_date <= addDays(todayISO(), 7)
    })
  }, [openTasks, dueFilter])

  const groupedOpenTasks = useMemo(
    () => groupTasks(filteredOpenTasks, groupBy),
    [filteredOpenTasks, groupBy]
  )

  const addList = async (): Promise<void> => {
    if (!newListName.trim()) return
    const color = LIST_COLORS[lists.length % LIST_COLORS.length]
    const list = await window.api.createList(newListName.trim(), color)
    setNewListName('')
    await refreshLists()
    setSelectedId(list.id)
  }

  const removeList = async (): Promise<void> => {
    if (!selected) return
    if (lists.length <= 1) {
      toast('You need at least one list', 'error')
      return
    }
    await window.api.deleteList(selected.id)
    setSelectedId(null)
    await refreshLists()
    await refreshTasks()
    toast('List deleted')
  }

  const renameList = async (): Promise<void> => {
    if (!selected || !renameValue.trim()) return
    await window.api.updateList(selected.id, renameValue.trim(), selected.color)
    setRenaming(false)
    await refreshLists()
  }

  const addTask = async (): Promise<void> => {
    if (!selected || !newTaskTitle.trim()) return
    await window.api.createTask({
      list_id: selected.id,
      title: newTaskTitle.trim(),
      due_date: newTaskDueDate || null,
      labels: newTaskLabels
    })
    setNewTaskTitle('')
    setNewTaskDueDate('')
    setNewTaskLabels('')
    await refreshTasks()
  }

  return (
    <div className="lists-layout">
      <div className="lists-rail">
        {lists.map((l) => {
          const count = tasks.filter((t) => t.list_id === l.id && t.status === 'open' && t.source_type !== 'meeting').length
          return (
            <button
              key={l.id}
              className={`list-chip ${selected?.id === l.id ? 'active' : ''}`}
              onClick={() => setSelectedId(l.id)}
            >
              <span className="list-dot" style={{ background: l.color }} />
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.name}</span>
              <span className="faint">{count}</span>
            </button>
          )
        })}
        <div className="row" style={{ marginTop: 12 }}>
          <input
            type="text"
            style={{ flex: 1, minWidth: 0 }}
            placeholder="New list…"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void addList()}
          />
          <button onClick={() => void addList()}>+</button>
        </div>
      </div>

      <div className="lists-main">
        {selected && (
          <>
            <div className="row" style={{ marginBottom: 14 }}>
              {renaming ? (
                <>
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void renameList()}
                    autoFocus
                  />
                  <button className="primary" onClick={() => void renameList()}>
                    Save
                  </button>
                  <button onClick={() => setRenaming(false)}>Cancel</button>
                </>
              ) : (
                <>
                  <h2 style={{ margin: 0, fontSize: 18 }}>{selected.name}</h2>
                  <button
                    className="ghost"
                    onClick={() => {
                      setRenameValue(selected.name)
                      setRenaming(true)
                    }}
                  >
                    Rename
                  </button>
                  <button className="ghost danger" onClick={() => void removeList()}>
                    Delete list
                  </button>
                </>
              )}
            </div>

            <div className="lists-controls">
              <div className="quick-add">
                <input
                  type="text"
                  placeholder="Add a task and press Enter…"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void addTask()}
                />
                <input type="date" value={newTaskDueDate} onChange={(e) => setNewTaskDueDate(e.target.value)} />
                <input
                  type="text"
                  placeholder="Labels (comma)"
                  value={newTaskLabels}
                  onChange={(e) => setNewTaskLabels(e.target.value)}
                />
                <button className="primary" onClick={() => void addTask()}>
                  Add task
                </button>
              </div>

              <div className="row" style={{ marginBottom: 0, flexWrap: 'wrap' }}>
                <span className="faint">Due date filter</span>
                <select value={dueFilter} onChange={(e) => setDueFilter(e.target.value as typeof dueFilter)}>
                  <option value="all">All</option>
                  <option value="overdue">Overdue</option>
                  <option value="today">Today</option>
                  <option value="week">Next 7 days</option>
                  <option value="none">No due date</option>
                </select>
                <span className="faint">Group by</span>
                <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as typeof groupBy)}>
                  <option value="none">None</option>
                  <option value="due">Due status</option>
                  <option value="priority">Priority</option>
                  <option value="label">Label</option>
                </select>
              </div>
            </div>

            {openTasks.length === 0 && doneTasks.length === 0 && (
              <div className="empty">No tasks yet. Add one above, or convert an email into a task.</div>
            )}

            <div className="task-groups">
              {groupedOpenTasks.map((group) => (
                <div key={group.label}>
                  {groupBy !== 'none' && (
                    <h3 style={{ marginTop: 16, fontSize: 12, textTransform: 'uppercase', color: 'var(--text-dim)' }}>
                      {group.label} ({group.tasks.length})
                    </h3>
                  )}
                  {group.tasks.map((t) => (
                    <TaskRow key={t.id} task={t} subtasks={childrenOf(t.id)} />
                  ))}
                </div>
              ))}
            </div>

            {doneTasks.length > 0 && (
              <>
                <h3 style={{ marginTop: 24, fontSize: 12, textTransform: 'uppercase', color: 'var(--text-dim)' }}>
                  Completed ({doneTasks.length})
                </h3>
                {doneTasks.map((t) => (
                  <TaskRow key={t.id} task={t} subtasks={childrenOf(t.id)} />
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
