import { ipcMain, BrowserWindow, app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { getDb } from './db'
import { importEmailBuffer } from './emailParser'
import { getSelectedOutlookEmails, getSelectedOutlookMeetings, cleanupTempFiles } from './outlookImport'
import { extractFromEmail, extractFromTranscript, listOllamaModels, transcribeAudioFile } from './ai'
import * as settings from './settings'
import type {
  AcceptItemInput,
  AudioFormat,
  SettingsUpdate,
  Email,
  EmailImportResult,
  OutlookMeetingImportResult,
  ExtractedItem,
  Meeting,
  MeetingProgress,
  NewTaskInput,
  NewNoteInput,
  Note,
  NoteUpdate,
  SearchResults,
  TaskAttachment,
  Task,
  TaskUpdate
} from '../shared/types'

function sendToAll(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(channel, payload)
  }
}

function meetingsDir(id: number): string {
  const dir = path.join(app.getPath('userData'), 'meetings', String(id))
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function taskAttachmentsDir(taskId: number): string {
  const dir = path.join(app.getPath('userData'), 'task-attachments', String(taskId))
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function insertExtractedItems(
  sourceType: 'email' | 'meeting',
  sourceId: number,
  items: { title: string; details: string; owner: string; suggested_due_date: string | null }[]
): ExtractedItem[] {
  const db = getDb()
  const stmt = db.prepare(
    'INSERT INTO extracted_items (source_type, source_id, title, details, owner, suggested_due_date) VALUES (?, ?, ?, ?, ?, ?)'
  )
  for (const item of items) {
    stmt.run(sourceType, sourceId, item.title, item.details, item.owner, item.suggested_due_date)
  }
  return db
    .prepare("SELECT * FROM extracted_items WHERE source_type = ? AND source_id = ? AND status = 'pending'")
    .all(sourceType, sourceId) as ExtractedItem[]
}

export function registerIpcHandlers(): void {
  // ---------- Lists ----------
  ipcMain.handle('lists:getAll', () => {
    return getDb().prepare('SELECT * FROM lists ORDER BY sort_order, id').all()
  })

  ipcMain.handle('lists:create', (_e, name: string, color: string) => {
    const db = getDb()
    const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM lists').get() as { m: number }
    const info = db.prepare('INSERT INTO lists (name, color, sort_order) VALUES (?, ?, ?)').run(name, color, max.m + 1)
    return db.prepare('SELECT * FROM lists WHERE id = ?').get(info.lastInsertRowid)
  })

  ipcMain.handle('lists:update', (_e, id: number, name: string, color: string) => {
    getDb().prepare('UPDATE lists SET name = ?, color = ? WHERE id = ?').run(name, color, id)
    return getDb().prepare('SELECT * FROM lists WHERE id = ?').get(id)
  })

  ipcMain.handle('lists:delete', (_e, id: number) => {
    getDb().prepare('DELETE FROM lists WHERE id = ?').run(id)
  })

  // ---------- Tasks ----------
  ipcMain.handle('tasks:getAll', () => {
    return getDb()
      .prepare('SELECT * FROM tasks ORDER BY status ASC, COALESCE(start_at, due_date) IS NULL, COALESCE(start_at, due_date) ASC, id DESC')
      .all()
  })

  ipcMain.handle('tasks:create', (_e, input: NewTaskInput) => {
    const db = getDb()
    const info = db
      .prepare(
        `INSERT INTO tasks (list_id, parent_task_id, title, notes, labels, due_date, start_at, end_at, priority, source_type, source_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.list_id,
        input.parent_task_id ?? null,
        input.title,
        input.notes ?? '',
        input.labels ?? '',
        input.due_date ?? null,
        input.start_at ?? null,
        input.end_at ?? null,
        input.priority ?? 'none',
        input.source_type ?? 'manual',
        input.source_id ?? null
      )
    return db.prepare('SELECT * FROM tasks WHERE id = ?').get(info.lastInsertRowid) as Task
  })

  ipcMain.handle('tasks:update', (_e, id: number, update: TaskUpdate) => {
    const db = getDb()
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Task | undefined
    if (!existing) throw new Error(`Task ${id} not found`)

    const merged = { ...existing, ...update }
    const completedAt =
      merged.status === 'done' ? (existing.status === 'done' ? existing.completed_at : new Date().toISOString()) : null

    db.prepare(
      `UPDATE tasks SET title = ?, notes = ?, labels = ?, due_date = ?, start_at = ?, end_at = ?, priority = ?, status = ?, list_id = ?, source_type = ?, source_id = ?, completed_at = ?
       WHERE id = ?`
    ).run(
      merged.title,
      merged.notes,
      merged.labels,
      merged.due_date,
      merged.start_at,
      merged.end_at,
      merged.priority,
      merged.status,
      merged.list_id,
      merged.source_type,
      merged.source_id,
      completedAt,
      id
    )
    return db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Task
  })

  ipcMain.handle('tasks:delete', (_e, id: number) => {
    getDb().prepare('DELETE FROM tasks WHERE id = ?').run(id)
    const dir = path.join(app.getPath('userData'), 'task-attachments', String(id))
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  })

  ipcMain.handle('tasks:attachEmail', (_e, taskId: number, emailId: number) => {
    const db = getDb()
    const task = db.prepare('SELECT id FROM tasks WHERE id = ?').get(taskId) as { id: number } | undefined
    const email = db.prepare('SELECT id FROM emails WHERE id = ?').get(emailId) as { id: number } | undefined
    if (!task || !email) throw new Error('Task or email not found')
    db.prepare('INSERT OR IGNORE INTO task_emails (task_id, email_id) VALUES (?, ?)').run(taskId, emailId)
    db.prepare("UPDATE tasks SET source_type = 'email', source_id = ? WHERE id = ?").run(emailId, taskId)
  })

  ipcMain.handle('tasks:detachEmail', (_e, taskId: number, emailId: number) => {
    const db = getDb()
    db.prepare('DELETE FROM task_emails WHERE task_id = ? AND email_id = ?').run(taskId, emailId)
    const task = db
      .prepare('SELECT id, source_type, source_id FROM tasks WHERE id = ?')
      .get(taskId) as { id: number; source_type: string; source_id: number | null } | undefined
    if (!task) return
    if (task.source_type === 'email' && task.source_id === emailId) {
      const replacement = db
        .prepare('SELECT email_id FROM task_emails WHERE task_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(taskId) as { email_id: number } | undefined
      if (replacement?.email_id) {
        db.prepare("UPDATE tasks SET source_type = 'email', source_id = ? WHERE id = ?").run(replacement.email_id, taskId)
      } else {
        db.prepare("UPDATE tasks SET source_type = 'manual', source_id = NULL WHERE id = ?").run(taskId)
      }
    }
  })

  ipcMain.handle('tasks:getLinkedEmails', (_e, taskId: number): Email[] => {
    const db = getDb()
    return db
      .prepare(
        `SELECT e.*
         FROM emails e
         WHERE e.id IN (
           SELECT te.email_id FROM task_emails te WHERE te.task_id = ?
           UNION
           SELECT t.source_id FROM tasks t WHERE t.id = ? AND t.source_type = 'email' AND t.source_id IS NOT NULL
         )
         ORDER BY e.received_at IS NULL, e.received_at DESC, e.id DESC`
      )
      .all(taskId, taskId) as Email[]
  })

  // ---------- Notes ----------
  ipcMain.handle('notes:getAll', (): Note[] => {
    return getDb().prepare('SELECT * FROM notes ORDER BY datetime(updated_at) DESC, id DESC').all() as Note[]
  })

  ipcMain.handle('notes:getByTask', (_e, taskId: number): Note[] => {
    return getDb()
      .prepare('SELECT * FROM notes WHERE task_id = ? ORDER BY datetime(updated_at) DESC, id DESC')
      .all(taskId) as Note[]
  })

  ipcMain.handle('notes:create', (_e, input: NewNoteInput): Note => {
    const db = getDb()
    const now = new Date().toISOString()
    const info = db
      .prepare('INSERT INTO notes (task_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(input.task_id ?? null, input.title ?? '', input.content ?? '', now, now)
    return db.prepare('SELECT * FROM notes WHERE id = ?').get(info.lastInsertRowid) as Note
  })

  ipcMain.handle('notes:update', (_e, noteId: number, update: NoteUpdate): Note => {
    const db = getDb()
    const existing = db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId) as Note | undefined
    if (!existing) throw new Error(`Note ${noteId} not found`)
    const merged = { ...existing, ...update }
    const updatedAt = new Date().toISOString()
    db.prepare('UPDATE notes SET task_id = ?, title = ?, content = ?, updated_at = ? WHERE id = ?').run(
      merged.task_id ?? null,
      merged.title ?? '',
      merged.content ?? '',
      updatedAt,
      noteId
    )
    return db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId) as Note
  })

  ipcMain.handle('notes:delete', (_e, noteId: number) => {
    getDb().prepare('DELETE FROM notes WHERE id = ?').run(noteId)
  })

  ipcMain.handle(
    'tasks:addAttachment',
    (_e, taskId: number, file: { name: string; data: ArrayBuffer; type?: string }): TaskAttachment => {
      const db = getDb()
      const task = db.prepare('SELECT id FROM tasks WHERE id = ?').get(taskId) as { id: number } | undefined
      if (!task) throw new Error('Task not found')
      const dir = taskAttachmentsDir(taskId)
      const ext = path.extname(file.name) || ''
      const base = path.basename(file.name, ext).replace(/[^\w\-. ]+/g, '_').slice(0, 80) || 'attachment'
      const stamp = Date.now()
      const finalName = `${base}-${stamp}${ext}`
      const finalPath = path.join(dir, finalName)
      const buf = Buffer.from(file.data)
      fs.writeFileSync(finalPath, buf)
      const info = db
        .prepare(
          `INSERT INTO task_attachments (task_id, file_name, mime_type, size_bytes, stored_path)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(taskId, file.name, file.type || 'application/octet-stream', buf.byteLength, finalPath)
      return db.prepare('SELECT id, task_id, file_name, mime_type, size_bytes, created_at FROM task_attachments WHERE id = ?').get(
        info.lastInsertRowid
      ) as TaskAttachment
    }
  )

  ipcMain.handle('tasks:getAttachments', (_e, taskId: number): TaskAttachment[] => {
    const db = getDb()
    return db
      .prepare(
        'SELECT id, task_id, file_name, mime_type, size_bytes, created_at FROM task_attachments WHERE task_id = ? ORDER BY id DESC'
      )
      .all(taskId) as TaskAttachment[]
  })

  ipcMain.handle('tasks:getAttachmentData', (_e, attachmentId: number): { name: string; type: string; data: ArrayBuffer } => {
    const db = getDb()
    const attachment = db
      .prepare('SELECT id, file_name, mime_type, stored_path FROM task_attachments WHERE id = ?')
      .get(attachmentId) as { id: number; file_name: string; mime_type: string; stored_path: string } | undefined
    if (!attachment) throw new Error('Attachment not found')
    if (!fs.existsSync(attachment.stored_path)) throw new Error('Attachment file is missing on disk')
    const buffer = fs.readFileSync(attachment.stored_path)
    return {
      name: attachment.file_name,
      type: attachment.mime_type || 'application/octet-stream',
      data: buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
    }
  })

  ipcMain.handle('tasks:deleteAttachment', (_e, attachmentId: number) => {
    const db = getDb()
    const attachment = db
      .prepare('SELECT id, stored_path FROM task_attachments WHERE id = ?')
      .get(attachmentId) as { id: number; stored_path: string } | undefined
    if (!attachment) return
    db.prepare('DELETE FROM task_attachments WHERE id = ?').run(attachmentId)
    try {
      fs.unlinkSync(attachment.stored_path)
    } catch {
      // ignore
    }
  })

  // ---------- Settings ----------
  ipcMain.handle('settings:get', () => {
    return settings.getAppSettings()
  })

  ipcMain.handle('settings:setApiKey', (_e, provider: 'openai' | 'anthropic', key: string) => {
    settings.setApiKey(provider, key)
    return settings.getAppSettings()
  })

  ipcMain.handle('settings:update', (_e, update: SettingsUpdate) => {
    settings.updateSettings(update)
    return settings.getAppSettings()
  })

  ipcMain.handle('ollama:listModels', async () => {
    return listOllamaModels()
  })

  // ---------- Emails ----------
  ipcMain.handle('emails:getAll', () => {
    return getDb().prepare('SELECT * FROM emails ORDER BY received_at IS NULL, received_at DESC, id DESC').all()
  })

  ipcMain.handle(
    'emails:importBuffers',
    async (_e, files: { name: string; data: ArrayBuffer }[]): Promise<EmailImportResult> => {
      const imported: Email[] = []
      const errors: string[] = []
      for (const file of files) {
        try {
          imported.push(await importEmailBuffer(Buffer.from(file.data), file.name))
        } catch (err) {
          errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      return { imported, errors }
    }
  )

  ipcMain.handle('emails:importFromOutlook', async (): Promise<EmailImportResult> => {
    const result = await getSelectedOutlookEmails()
    if (result.error) return { imported: [], errors: [result.error] }
    if (result.paths.length === 0) return { imported: [], errors: ['No emails selected in Outlook.'] }

    const imported: Email[] = []
    const errors: string[] = []
    for (const p of result.paths) {
      try {
        imported.push(await importEmailBuffer(fs.readFileSync(p), path.basename(p)))
      } catch (err) {
        errors.push(`${path.basename(p)}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    cleanupTempFiles(result.paths)
    return { imported, errors }
  })

  ipcMain.handle('meetings:importFromOutlook', async (): Promise<OutlookMeetingImportResult> => {
    const result = await getSelectedOutlookMeetings()
    if (result.error) return { imported: 0, errors: [result.error] }
    if (result.items.length === 0) return { imported: 0, errors: ['No meetings selected in Outlook calendar.'] }
    const db = getDb()
    const defaultList = db.prepare('SELECT id FROM lists ORDER BY sort_order, id LIMIT 1').get() as { id: number } | undefined
    if (!defaultList) return { imported: 0, errors: ['No task list available. Create a list first.'] }
    let imported = 0
    const errors: string[] = []
    for (const item of result.items) {
      try {
        const dueDate = item.start_at.slice(0, 10)
        db.prepare(
          `INSERT INTO tasks (list_id, title, notes, labels, due_date, start_at, end_at, priority, source_type)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'none', 'meeting')`
        ).run(
          defaultList.id,
          item.subject || 'Outlook meeting',
          [item.organizer ? `Organizer: ${item.organizer}` : '', item.location ? `Location: ${item.location}` : '', item.body].filter(Boolean).join('\n\n'),
          'meeting,outlook',
          dueDate,
          item.start_at,
          item.end_at
        )
        imported += 1
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err))
      }
    }
    return { imported, errors }
  })

  ipcMain.handle('emails:analyze', async (_e, emailId: number): Promise<ExtractedItem[]> => {
    const db = getDb()
    const email = db.prepare('SELECT * FROM emails WHERE id = ?').get(emailId) as Email | undefined
    if (!email) throw new Error(`Email ${emailId} not found`)

    const result = await extractFromEmail(email)
    db.prepare('UPDATE emails SET ai_summary = ? WHERE id = ?').run(result.summary, emailId)
    // Clear any previous pending items for a re-run
    db.prepare("DELETE FROM extracted_items WHERE source_type = 'email' AND source_id = ? AND status = 'pending'").run(
      emailId
    )
    return insertExtractedItems('email', emailId, result.action_items)
  })

  ipcMain.handle('emails:delete', (_e, id: number) => {
    const db = getDb()
    const email = db.prepare('SELECT * FROM emails WHERE id = ?').get(id) as Email | undefined
    if (email?.raw_path) {
      try {
        fs.unlinkSync(email.raw_path)
      } catch {
        // ignore
      }
    }
    db.prepare("DELETE FROM extracted_items WHERE source_type = 'email' AND source_id = ?").run(id)
    db.prepare('DELETE FROM emails WHERE id = ?').run(id)
  })

  // ---------- Meetings ----------
  ipcMain.handle('meetings:getAll', () => {
    return getDb().prepare('SELECT * FROM meetings ORDER BY id DESC').all()
  })

  ipcMain.handle('meetings:start', (_e, title: string): Meeting => {
    const db = getDb()
    const info = db
      .prepare("INSERT INTO meetings (title, started_at, status) VALUES (?, datetime('now'), 'recording')")
      .run(title || 'Untitled meeting')
    const id = Number(info.lastInsertRowid)
    const dir = meetingsDir(id)
    db.prepare('UPDATE meetings SET audio_dir = ? WHERE id = ?').run(dir, id)
    return db.prepare('SELECT * FROM meetings WHERE id = ?').get(id) as Meeting
  })

  ipcMain.handle(
    'meetings:appendChunk',
    (_e, meetingId: number, index: number, data: ArrayBuffer, format: AudioFormat = 'webm') => {
      const dir = meetingsDir(meetingId)
      const file = path.join(dir, `segment-${String(index).padStart(3, '0')}.${format}`)
      fs.writeFileSync(file, Buffer.from(data))
    }
  )

  ipcMain.handle('meetings:discard', (_e, meetingId: number) => {
    const db = getDb()
    const meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(meetingId) as Meeting | undefined
    if (meeting?.audio_dir) {
      try {
        fs.rmSync(meeting.audio_dir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    }
    db.prepare("DELETE FROM extracted_items WHERE source_type = 'meeting' AND source_id = ?").run(meetingId)
    db.prepare('DELETE FROM meetings WHERE id = ?').run(meetingId)
  })

  ipcMain.handle('meetings:finalize', async (_e, meetingId: number, durationSeconds: number): Promise<Meeting> => {
    const db = getDb()
    const meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(meetingId) as Meeting | undefined
    if (!meeting) throw new Error(`Meeting ${meetingId} not found`)

    db.prepare("UPDATE meetings SET status = 'processing', duration_seconds = ? WHERE id = ?").run(
      Math.round(durationSeconds),
      meetingId
    )

    const progress = (p: Omit<MeetingProgress, 'meetingId'>): void =>
      sendToAll('meetings:progress', { meetingId, ...p } satisfies MeetingProgress)

    try {
      const dir = meetingsDir(meetingId)
      const segments = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.webm') || f.endsWith('.wav'))
        .sort()
      if (segments.length === 0) throw new Error('No audio was recorded.')

      const parts: string[] = []
      for (let i = 0; i < segments.length; i++) {
        progress({ stage: 'transcribing', segment: i + 1, totalSegments: segments.length })
        const text = await transcribeAudioFile(path.join(dir, segments[i]))
        if (text) parts.push(text)
      }
      const transcript = parts.join('\n')

      progress({ stage: 'extracting' })
      const result = await extractFromTranscript(meeting.title, transcript)

      db.prepare("UPDATE meetings SET transcript = ?, ai_summary = ?, status = 'ready', error_message = NULL WHERE id = ?").run(
        transcript,
        result.summary,
        meetingId
      )
      insertExtractedItems('meeting', meetingId, result.action_items)
      progress({ stage: 'done' })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      db.prepare("UPDATE meetings SET status = 'error', error_message = ? WHERE id = ?").run(message, meetingId)
      progress({ stage: 'error', message })
    }

    return db.prepare('SELECT * FROM meetings WHERE id = ?').get(meetingId) as Meeting
  })

  ipcMain.handle('meetings:retryProcessing', async (_e, meetingId: number): Promise<Meeting> => {
    const db = getDb()
    const meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(meetingId) as Meeting | undefined
    if (!meeting) throw new Error(`Meeting ${meetingId} not found`)

    const progress = (p: Omit<MeetingProgress, 'meetingId'>): void =>
      sendToAll('meetings:progress', { meetingId, ...p } satisfies MeetingProgress)

    db.prepare("UPDATE meetings SET status = 'processing' WHERE id = ?").run(meetingId)
    try {
      let transcript = meeting.transcript
      if (!transcript) {
        const dir = meetingsDir(meetingId)
        const segments = fs
          .readdirSync(dir)
          .filter((f) => f.endsWith('.webm') || f.endsWith('.wav'))
          .sort()
        if (segments.length === 0) throw new Error('No audio found for this meeting.')
        const parts: string[] = []
        for (let i = 0; i < segments.length; i++) {
          progress({ stage: 'transcribing', segment: i + 1, totalSegments: segments.length })
          const text = await transcribeAudioFile(path.join(dir, segments[i]))
          if (text) parts.push(text)
        }
        transcript = parts.join('\n')
      }

      progress({ stage: 'extracting' })
      const result = await extractFromTranscript(meeting.title, transcript)
      db.prepare("UPDATE meetings SET transcript = ?, ai_summary = ?, status = 'ready', error_message = NULL WHERE id = ?").run(
        transcript,
        result.summary,
        meetingId
      )
      db.prepare("DELETE FROM extracted_items WHERE source_type = 'meeting' AND source_id = ? AND status = 'pending'").run(
        meetingId
      )
      insertExtractedItems('meeting', meetingId, result.action_items)
      progress({ stage: 'done' })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      db.prepare("UPDATE meetings SET status = 'error', error_message = ? WHERE id = ?").run(message, meetingId)
      progress({ stage: 'error', message })
    }
    return db.prepare('SELECT * FROM meetings WHERE id = ?').get(meetingId) as Meeting
  })

  // ---------- Extracted items / review ----------
  ipcMain.handle('extracted:getPending', (_e, sourceType?: string, sourceId?: number) => {
    const db = getDb()
    if (sourceType && sourceId != null) {
      return db
        .prepare("SELECT * FROM extracted_items WHERE status = 'pending' AND source_type = ? AND source_id = ? ORDER BY id")
        .all(sourceType, sourceId)
    }
    return db.prepare("SELECT * FROM extracted_items WHERE status = 'pending' ORDER BY id DESC").all()
  })

  ipcMain.handle('extracted:accept', (_e, items: AcceptItemInput[]): Task[] => {
    const db = getDb()
    const created: Task[] = []
    const acceptTx = db.transaction((inputs: AcceptItemInput[]) => {
      for (const item of inputs) {
        const extracted = db.prepare('SELECT * FROM extracted_items WHERE id = ?').get(item.extracted_id) as
          | ExtractedItem
          | undefined
        if (!extracted) continue
        const info = db
          .prepare(
            `INSERT INTO tasks (list_id, title, notes, due_date, priority, source_type, source_id)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(item.list_id, item.title, item.notes, item.due_date, item.priority, extracted.source_type, extracted.source_id)
        db.prepare("UPDATE extracted_items SET status = 'accepted' WHERE id = ?").run(item.extracted_id)
        created.push(db.prepare('SELECT * FROM tasks WHERE id = ?').get(info.lastInsertRowid) as Task)
      }
    })
    acceptTx(items)
    return created
  })

  ipcMain.handle('extracted:dismiss', (_e, id: number) => {
    getDb().prepare("UPDATE extracted_items SET status = 'dismissed' WHERE id = ?").run(id)
  })

  // ---------- Search ----------
  ipcMain.handle('search:all', (_e, query: string): SearchResults => {
    const db = getDb()
    const like = `%${query}%`
    return {
      tasks: db
        .prepare('SELECT * FROM tasks WHERE title LIKE ? OR notes LIKE ? ORDER BY id DESC LIMIT 25')
        .all(like, like) as Task[],
      emails: db
        .prepare(
          'SELECT * FROM emails WHERE subject LIKE ? OR sender LIKE ? OR body_text LIKE ? ORDER BY received_at IS NULL, received_at DESC, id DESC LIMIT 25'
        )
        .all(like, like, like) as Email[],
      meetings: []
    }
  })
}
