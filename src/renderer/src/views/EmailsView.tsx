import React, { useEffect, useState } from 'react'
import type { Email, Priority } from '../../../shared/types'
import { useStore } from '../store'
import { formatDateTime } from '../dates'

interface Props {
  focusedEmailId?: number | null
  onEmailFocused?: () => void
}

function cleanSender(sender: string): string {
  if (!sender) return ''
  const compact = sender.replace(/\s+/g, ' ').trim()
  if (/\/o=|\/ou=|\/cn=|exchangelabs/i.test(compact)) {
    const beforeAngle = compact.split('<')[0]?.trim()
    return beforeAngle || 'Unknown'
  }
  return compact
}

export default function EmailsView({ focusedEmailId = null, onEmailFocused }: Props): React.JSX.Element {
  const { lists, tasks, toast, refreshTasks } = useStore()
  const [emails, setEmails] = useState<Email[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [importing, setImporting] = useState(false)
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDueDate, setTaskDueDate] = useState('')
  const [taskPriority, setTaskPriority] = useState<Priority>('none')
  const [taskLabels, setTaskLabels] = useState('')
  const [targetTaskId, setTargetTaskId] = useState<number | null>(null)
  const [savingTask, setSavingTask] = useState(false)
  const [attachingTask, setAttachingTask] = useState(false)

  const selected = emails.find((e) => e.id === selectedId) ?? emails[0] ?? null

  const refresh = async (): Promise<void> => setEmails(await window.api.getEmails())

  useEffect(() => {
    void refresh()
  }, [])

  useEffect(() => {
    if (!selected) return
    setTaskTitle(selected.subject || '')
    setTaskDueDate('')
    setTaskPriority('none')
    setTaskLabels('')
  }, [selected?.id, selected])

  useEffect(() => {
    if (!targetTaskId && tasks[0]) setTargetTaskId(tasks[0].id)
  }, [tasks, targetTaskId])

  useEffect(() => {
    if (!focusedEmailId) return
    setSelectedId(focusedEmailId)
    onEmailFocused?.()
  }, [focusedEmailId, onEmailFocused])

  const handleFiles = async (files: FileList | File[]): Promise<void> => {
    const list = Array.from(files).filter((f) => /\.(msg|eml)$/i.test(f.name))
    if (list.length === 0) {
      toast('Drop .msg or .eml files (drag the email from Outlook to your desktop first, then drop it here)', 'error')
      return
    }
    setImporting(true)
    try {
      const payload = await Promise.all(list.map(async (f) => ({ name: f.name, data: await f.arrayBuffer() })))
      const result = await window.api.importEmailFiles(payload)
      await refresh()
      if (result.imported.length > 0) {
        setSelectedId(result.imported[0].id)
        toast(`Imported ${result.imported.length} email${result.imported.length === 1 ? '' : 's'}`)
      }
      for (const err of result.errors) toast(err, 'error')
    } finally {
      setImporting(false)
    }
  }

  const importFromOutlook = async (): Promise<void> => {
    setImporting(true)
    try {
      const result = await window.api.importFromOutlook()
      await refresh()
      if (result.imported.length > 0) {
        setSelectedId(result.imported[0].id)
        toast(`Imported ${result.imported.length} email${result.imported.length === 1 ? '' : 's'} from Outlook`)
      }
      for (const err of result.errors) toast(err, 'error')
    } finally {
      setImporting(false)
    }
  }

  const createTaskFromEmail = async (): Promise<void> => {
    if (!selected) return
    const defaultListId = lists[0]?.id
    if (!defaultListId) {
      toast('Create a list first', 'error')
      return
    }
    if (!taskTitle.trim()) {
      toast('Task title is required', 'error')
      return
    }
    setSavingTask(true)
    try {
      const task = await window.api.createTask({
        list_id: defaultListId,
        title: taskTitle.trim(),
        notes: '',
        labels: taskLabels,
        due_date: taskDueDate || null,
        priority: taskPriority,
        source_type: 'email',
        source_id: selected.id
      })
      await window.api.attachEmailToTask(task.id, selected.id)
      await refreshTasks()
      toast('Task created from email')
    } finally {
      setSavingTask(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (!selected) return
    await window.api.deleteEmail(selected.id)
    setSelectedId(null)
    await refresh()
    toast('Email deleted')
  }

  const attachToExistingTask = async (): Promise<void> => {
    if (!selected || !targetTaskId) return
    const task = tasks.find((item) => item.id === targetTaskId)
    if (!task) {
      toast('Task no longer exists', 'error')
      return
    }
    setAttachingTask(true)
    try {
      await window.api.attachEmailToTask(task.id, selected.id)
      await refreshTasks()
      toast('Email attached to selected task')
    } finally {
      setAttachingTask(false)
    }
  }

  return (
    <div
      className="emails-page"
      onDragOver={(e) => {
        e.preventDefault()
      }}
      onDrop={(e) => {
        e.preventDefault()
        void handleFiles(e.dataTransfer.files)
      }}
      style={{ height: '100%' }}
    >
      <div className="emails-layout">
        <div className="email-list">
          <div className="email-tools">
            <button className="primary" disabled={importing} onClick={() => void importFromOutlook()}>
              {importing ? 'Importing…' : 'Import email from Outlook'}
            </button>
            <div className="faint">You can also drag .msg/.eml files into this page.</div>
          </div>
          {emails.length === 0 && <div className="empty">No emails imported yet.</div>}
          {emails.map((email) => (
            <button
              key={email.id}
              className={`email-item ${selected?.id === email.id ? 'active' : ''}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-work-assistant-email-id', String(email.id))
                e.dataTransfer.setData('text/email-id', String(email.id))
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onClick={() => setSelectedId(email.id)}
            >
              <div className="subject">{email.subject || '(no subject)'}</div>
              <div className="faint">{cleanSender(email.sender)}</div>
              <div className="faint">{formatDateTime(email.received_at)}</div>
            </button>
          ))}
        </div>

        {selected && (
          <div className="email-detail card">
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h2 style={{ margin: '0 0 4px', fontSize: 16 }}>{selected.subject || '(no subject)'}</h2>
                <div className="faint">
                  {cleanSender(selected.sender)} · {formatDateTime(selected.received_at)}
                </div>
              </div>
              <button className="ghost danger" onClick={() => void remove()}>
                Delete
              </button>
            </div>

            <div className="row" style={{ margin: '14px 0', flexWrap: 'wrap' }}>
              <input
                type="text"
                style={{ flex: 1, minWidth: 220 }}
                placeholder="Task title"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
              />
              <input type="date" value={taskDueDate} onChange={(e) => setTaskDueDate(e.target.value)} />
              <select value={taskPriority} onChange={(e) => setTaskPriority(e.target.value as Priority)}>
                <option value="none">No priority</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
              <button className="primary" disabled={savingTask} onClick={() => void createTaskFromEmail()}>
                {savingTask ? 'Saving…' : 'Add as task'}
              </button>
            </div>

            <input
              type="text"
              placeholder="Labels (comma separated)"
              value={taskLabels}
              onChange={(e) => setTaskLabels(e.target.value)}
            />
            <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
              <span className="faint">Attach this email to existing task</span>
              <select value={targetTaskId ?? ''} onChange={(e) => setTargetTaskId(Number(e.target.value))}>
                {tasks
                  .filter((task) => task.status === 'open')
                  .map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title}
                    </option>
                  ))}
              </select>
              <button className="ghost" disabled={attachingTask || !targetTaskId} onClick={() => void attachToExistingTask()}>
                {attachingTask ? 'Attaching…' : 'Attach to task'}
              </button>
              <span className="faint">You can also drag this email onto a task in the Tasks view.</span>
            </div>

            <h3 style={{ marginTop: 16 }}>Email body</h3>
            <div className="email-body">{selected.body_text || '(empty body)'}</div>
          </div>
        )}
      </div>
    </div>
  )
}
