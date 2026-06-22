import React, { useEffect, useState } from 'react'
import type { Email, Note, Task, TaskAttachment } from '../../../shared/types'
import { useStore } from '../store'
import { formatDue, isOverdue } from '../dates'

interface Props {
  task: Task
  subtasks?: Task[]
  showList?: boolean
}

const stripEmailAttachmentBlocks = (value: string): string =>
  value
    .replace(/\[Email #\d+\][\s\S]*?(?=\n\n---\n\[Email #|\s*$)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

function cleanSender(sender: string): string {
  if (!sender) return ''
  const compact = sender.replace(/\s+/g, ' ').trim()
  if (/\/o=|\/ou=|\/cn=|exchangelabs/i.test(compact)) {
    const beforeAngle = compact.split('<')[0]?.trim()
    return beforeAngle || 'Unknown'
  }
  return compact
}

export default function TaskRow({ task, subtasks = [], showList = false }: Props): React.JSX.Element {
  const { lists, refreshTasks, toast } = useStore()
  const previewNotes = stripEmailAttachmentBlocks(task.notes)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(task.title)
  const [notes, setNotes] = useState(stripEmailAttachmentBlocks(task.notes))
  const [labels, setLabels] = useState(task.labels ?? '')
  const [dueDate, setDueDate] = useState(task.due_date ?? '')
  const [priority, setPriority] = useState(task.priority)
  const [listId, setListId] = useState(task.list_id)
  const [subtaskTitle, setSubtaskTitle] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [linkedEmails, setLinkedEmails] = useState<Email[]>([])
  const [linkedNotes, setLinkedNotes] = useState<Note[]>([])
  const [attachments, setAttachments] = useState<TaskAttachment[]>([])
  const [uploading, setUploading] = useState(false)

  const list = lists.find((l) => l.id === task.list_id)

  const toggleDone = async (): Promise<void> => {
    await window.api.updateTask(task.id, { status: task.status === 'done' ? 'open' : 'done' })
    await refreshTasks()
  }

  const save = async (): Promise<void> => {
    if (!title.trim()) return
    await window.api.updateTask(task.id, {
      title: title.trim(),
      notes,
      labels,
      due_date: dueDate || null,
      priority,
      list_id: listId
    })
    setEditing(false)
    await refreshTasks()
  }

  const remove = async (): Promise<void> => {
    await window.api.deleteTask(task.id)
    await refreshTasks()
    toast('Task deleted')
  }

  const addSubtask = async (): Promise<void> => {
    if (!subtaskTitle.trim()) return
    await window.api.createTask({ list_id: task.list_id, parent_task_id: task.id, title: subtaskTitle.trim() })
    setSubtaskTitle('')
    await refreshTasks()
  }

  useEffect(() => {
    if (!editing) return
    let active = true
    void Promise.all([window.api.getTaskLinkedEmails(task.id), window.api.getTaskAttachments(task.id), window.api.getTaskNotes(task.id)]).then(
      ([emails, files, notes]) => {
        if (!active) return
        setLinkedEmails(emails)
        setAttachments(files)
        setLinkedNotes(notes)
      }
    )
    return () => {
      active = false
    }
  }, [editing, task.id])

  const attachEmailById = async (emailId: number): Promise<void> => {
    await window.api.attachEmailToTask(task.id, emailId)
    await refreshTasks()
    if (editing) setLinkedEmails(await window.api.getTaskLinkedEmails(task.id))
    toast('Email attached to task')
  }

  const detachEmailById = async (emailId: number): Promise<void> => {
    await window.api.removeEmailFromTask(task.id, emailId)
    await refreshTasks()
    if (editing) setLinkedEmails(await window.api.getTaskLinkedEmails(task.id))
    toast('Email removed from task')
  }

  const refreshAttachments = async (): Promise<void> => {
    setAttachments(await window.api.getTaskAttachments(task.id))
  }

  const attachFilesAsLinks = async (): Promise<void> => {
    const picker = (window as unknown as { showOpenFilePicker?: Function }).showOpenFilePicker
    const addByLink = (window.api as unknown as {
      addTaskAttachmentLink?: (
        taskId: number,
        payload: { name: string; type?: string; size?: number; handle: FileSystemFileHandle }
      ) => Promise<TaskAttachment>
    }).addTaskAttachmentLink
    if (!picker || !addByLink) {
      toast('Linked-file mode is not supported in this browser.', 'error')
      return
    }
    setUploading(true)
    try {
      const handles = (await picker({
        multiple: true
      })) as FileSystemFileHandle[]
      for (const handle of handles) {
        if (handle.kind !== 'file') continue
        const file = await handle.getFile()
        await addByLink(task.id, {
          name: file.name,
          type: file.type,
          size: file.size,
          handle
        })
      }
      await refreshAttachments()
      toast(`Stored ${handles.length} file${handles.length === 1 ? '' : 's'}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not link file'
      if (!/abort/i.test(message)) toast(message, 'error')
    } finally {
      setUploading(false)
    }
  }

  const openAttachment = async (attachment: TaskAttachment): Promise<void> => {
    try {
      const payload = await window.api.getTaskAttachmentData(attachment.id)
      const blob = new Blob([payload.data], { type: payload.type || 'application/octet-stream' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = payload.name
      link.target = '_blank'
      link.rel = 'noreferrer'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not open attachment', 'error')
    }
  }

  const removeAttachment = async (attachmentId: number): Promise<void> => {
    try {
      await window.api.deleteTaskAttachment(attachmentId)
      await refreshAttachments()
      toast('Attachment removed')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not remove attachment', 'error')
    }
  }

  const openEmail = (emailId: number): void => {
    window.dispatchEvent(new CustomEvent('work-assistant:open-email', { detail: { emailId } }))
  }

  const openNote = (noteId: number): void => {
    window.dispatchEvent(new CustomEvent('work-assistant:open-note', { detail: { noteId } }))
  }

  const createLinkedNote = async (): Promise<void> => {
    const note = await window.api.createNote({ task_id: task.id, title: task.title, content: '' })
    setLinkedNotes(await window.api.getTaskNotes(task.id))
    toast('Note linked to task')
    openNote(note.id)
  }

  return (
    <div>
      <div
        className={`task-row ${task.status === 'done' ? 'done' : ''} ${dragOver ? 'drag-over' : ''}`}
        onDragOver={(e) => {
          const types = Array.from(e.dataTransfer.types)
          if (
            types.includes('application/x-work-assistant-email-id') ||
            types.includes('text/email-id')
          ) {
            e.preventDefault()
            setDragOver(true)
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          const raw =
            e.dataTransfer.getData('application/x-work-assistant-email-id') || e.dataTransfer.getData('text/email-id')
          const emailId = Number(raw)
          if (emailId) {
            void attachEmailById(emailId)
            return
          }
        }}
      >
        <input type="checkbox" checked={task.status === 'done'} onChange={() => void toggleDone()} />
        <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => setEditing((prev) => !prev)}>
          <div className="task-title">{task.title}</div>
          <div className="task-meta">
            {task.due_date && (
              <span className={`pill ${isOverdue(task.due_date) && task.status !== 'done' ? 'overdue' : 'due'}`}>
                {formatDue(task.due_date)}
              </span>
            )}
            {task.priority !== 'none' && <span className={`pill ${task.priority}`}>{task.priority}</span>}
            {task.source_type !== 'manual' && <span className="pill source">from {task.source_type}</span>}
            {showList && list && (
              <span className="pill source" style={{ color: list.color }}>
                {list.name}
              </span>
            )}
            {task.labels
              .split(',')
              .map((label) => label.trim())
              .filter(Boolean)
              .map((label) => (
                <span key={label} className="pill source">
                  #{label}
                </span>
              ))}
            {previewNotes && <span className="faint">{previewNotes.slice(0, 80)}</span>}
          </div>
        </div>
        <button className="ghost danger" onClick={() => void remove()}>
          ✕
        </button>
      </div>

      {editing && (
        <div className="task-editor">
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Task title" />
          {linkedEmails.length > 0 && (
            <div className="task-linked">
              <div className="faint">Linked emails (double click to open)</div>
              <div className="task-linked-list">
                {linkedEmails.map((email) => (
                  <div key={email.id} className="task-linked-email task-email-chip">
                    <button
                      className="linkish"
                      onDoubleClick={() => openEmail(email.id)}
                      title="Double click to open email in Mail"
                    >
                      <b>{email.subject || '(no subject)'}</b>
                      <span className="faint">{cleanSender(email.sender)}</span>
                    </button>
                    <button className="ghost danger task-email-remove" title="Remove linked email" onClick={() => void detachEmailById(email.id)}>
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="task-linked">
            <div className="row">
              <div className="faint">Linked notes</div>
              <button className="ghost" onClick={() => void createLinkedNote()}>
                New note
              </button>
            </div>
            {linkedNotes.length > 0 && (
              <div className="task-linked-list">
                {linkedNotes.map((note) => (
                  <button key={note.id} className="task-linked-email" onClick={() => openNote(note.id)}>
                    <b>{note.title || 'Untitled note'}</b>
                    <span className="faint">{note.content.slice(0, 90) || 'Open note...'}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="task-linked">
            <div className="row">
              <button className="ghost" disabled={uploading} onClick={() => void attachFilesAsLinks()}>
                {uploading ? 'Storing…' : 'Store file'}
              </button>
              <span className="faint">links to original file (not copied)</span>
            </div>
            {attachments.length > 0 && (
              <div className="task-linked-list">
                {attachments.map((attachment) => (
                  <div key={attachment.id} className="task-linked-email task-file">
                    <button className="linkish" onClick={() => void openAttachment(attachment)}>
                      <b>{attachment.file_name}</b>
                    </button>
                    <span className="faint">
                      {attachment.storage_mode === 'link'
                        ? 'linked file'
                        : `${Math.max(1, Math.round(attachment.size_bytes / 1024))} KB`}
                    </span>
                    <button className="ghost danger" onClick={() => void removeAttachment(attachment.id)}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes" />
          <input
            type="text"
            value={labels}
            onChange={(e) => setLabels(e.target.value)}
            placeholder="Labels (comma separated)"
          />
          <div className="grid">
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            <select value={priority} onChange={(e) => setPriority(e.target.value as Task['priority'])}>
              <option value="none">No priority</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
            <select value={listId} onChange={(e) => setListId(Number(e.target.value))}>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="row">
            <input
              type="text"
              style={{ flex: 1 }}
              placeholder="Add a subtask…"
              value={subtaskTitle}
              onChange={(e) => setSubtaskTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void addSubtask()}
            />
            <button onClick={() => void addSubtask()}>Add</button>
            <div className="spacer" />
            <button className="primary" onClick={() => void save()}>
              Save
            </button>
          </div>
        </div>
      )}

      {subtasks.length > 0 && (
        <div className="task-children">
          {subtasks.map((sub) => (
            <TaskRow key={sub.id} task={sub} />
          ))}
        </div>
      )}
    </div>
  )
}
