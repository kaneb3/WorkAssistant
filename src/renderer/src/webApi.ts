import type {
  AcceptItemInput,
  AppSettings,
  Email,
  EmailImportResult,
  ExtractedItem,
  List,
  Meeting,
  MeetingProgress,
  NewTaskInput,
  NewNoteInput,
  Note,
  NoteUpdate,
  OutlookMeetingImportResult,
  SearchResults,
  SettingsUpdate,
  Task,
  TaskAttachment,
  TaskUpdate
} from '../../shared/types'
import MsgReaderModule from '@kenjiuno/msgreader'

interface TaskEmailLink {
  task_id: number
  email_id: number
  created_at: string
}

interface TaskAttachmentRecord extends TaskAttachment {
  data_base64?: string
}

interface IdbAttachmentRow {
  id: number
  task_id: number
  data?: ArrayBuffer
  handle?: FileSystemFileHandle
}

const MsgReader: any = (MsgReaderModule as any).default ?? MsgReaderModule

interface DbState {
  lists: List[]
  tasks: Task[]
  notes: Note[]
  emails: Email[]
  taskEmails: TaskEmailLink[]
  taskAttachments: TaskAttachmentRecord[]
  nextIds: {
    list: number
    task: number
    note: number
    email: number
    attachment: number
  }
  settings: AppSettings
}

const KEY = 'work-assistant-web-db-v1'
const ATTACHMENTS_DB = 'work-assistant-attachments-v1'
const ATTACHMENTS_STORE = 'attachments'

const DEFAULT_SETTINGS: AppSettings = {
  provider: 'openai',
  model: 'gpt-4o-mini',
  hasOpenAIKey: false,
  hasAnthropicKey: false,
  ollamaUrl: 'http://localhost:11434',
  transcription: 'openai',
  whisperExePath: '',
  whisperModelPath: ''
}

function nowIso(): string {
  return new Date().toISOString()
}

function createInitialState(): DbState {
  return {
    lists: [{ id: 1, name: 'My Tasks', color: '#6c8cff', sort_order: 0 }],
    tasks: [],
    notes: [],
    emails: [],
    taskEmails: [],
    taskAttachments: [],
    nextIds: { list: 2, task: 1, note: 1, email: 1, attachment: 1 },
    settings: DEFAULT_SETTINGS
  }
}

function loadDb(): DbState {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '')
    if (!parsed || !Array.isArray(parsed.lists)) return createInitialState()
    const base = createInitialState()
    const parsedNext = (parsed.nextIds ?? {}) as Partial<DbState['nextIds']>
    const nextIds: DbState['nextIds'] = {
      list: Number.isFinite(parsedNext.list) ? Number(parsedNext.list) : base.nextIds.list,
      task: Number.isFinite(parsedNext.task) ? Number(parsedNext.task) : base.nextIds.task,
      note: Number.isFinite(parsedNext.note) ? Number(parsedNext.note) : base.nextIds.note,
      email: Number.isFinite(parsedNext.email) ? Number(parsedNext.email) : base.nextIds.email,
      attachment: Number.isFinite(parsedNext.attachment) ? Number(parsedNext.attachment) : base.nextIds.attachment
    }
    return {
      ...base,
      ...parsed,
      nextIds,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) }
    } as DbState
  } catch {
    return createInitialState()
  }
}

function saveDb(state: DbState): void {
  localStorage.setItem(KEY, JSON.stringify(state))
}

function nextId(state: DbState, key: 'list' | 'task' | 'note' | 'email' | 'attachment'): number {
  const current = state.nextIds[key]
  const id = Number.isFinite(current) && current > 0 ? current : 1
  state.nextIds[key] = id + 1
  return id
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

function openAttachmentsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(ATTACHMENTS_DB, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(ATTACHMENTS_STORE)) {
        const store = db.createObjectStore(ATTACHMENTS_STORE, { keyPath: 'id' })
        store.createIndex('task_id', 'task_id', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB'))
  })
}

function idbPutAttachment(id: number, taskId: number, data: ArrayBuffer): Promise<void> {
  return new Promise((resolve, reject) => {
    void openAttachmentsDb()
      .then((db) => {
        const tx = db.transaction(ATTACHMENTS_STORE, 'readwrite')
        const store = tx.objectStore(ATTACHMENTS_STORE)
        store.put({ id, task_id: taskId, data })
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => {
          db.close()
          reject(tx.error ?? new Error('Failed to store attachment'))
        }
      })
      .catch(reject)
  })
}

function idbPutAttachmentHandle(id: number, taskId: number, handle: FileSystemFileHandle): Promise<void> {
  return new Promise((resolve, reject) => {
    void openAttachmentsDb()
      .then((db) => {
        const tx = db.transaction(ATTACHMENTS_STORE, 'readwrite')
        const store = tx.objectStore(ATTACHMENTS_STORE)
        store.put({ id, task_id: taskId, handle } satisfies IdbAttachmentRow)
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => {
          db.close()
          reject(tx.error ?? new Error('Failed to store file link'))
        }
      })
      .catch(reject)
  })
}

function idbGetAttachmentRow(id: number): Promise<IdbAttachmentRow | null> {
  return new Promise((resolve, reject) => {
    void openAttachmentsDb()
      .then((db) => {
        const tx = db.transaction(ATTACHMENTS_STORE, 'readonly')
        const store = tx.objectStore(ATTACHMENTS_STORE)
        const req = store.get(id)
        req.onsuccess = () => {
          const row = req.result as IdbAttachmentRow | undefined
          db.close()
          resolve(row ?? null)
        }
        req.onerror = () => {
          db.close()
          reject(req.error ?? new Error('Failed to load attachment'))
        }
      })
      .catch(reject)
  })
}

function idbDeleteAttachment(id: number): Promise<void> {
  return new Promise((resolve, reject) => {
    void openAttachmentsDb()
      .then((db) => {
        const tx = db.transaction(ATTACHMENTS_STORE, 'readwrite')
        tx.objectStore(ATTACHMENTS_STORE).delete(id)
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => {
          db.close()
          reject(tx.error ?? new Error('Failed to delete attachment'))
        }
      })
      .catch(reject)
  })
}

async function migrateLegacyAttachment(record: TaskAttachmentRecord): Promise<void> {
  if (!record.data_base64) return
  const buffer = base64ToArrayBuffer(record.data_base64)
  await idbPutAttachment(record.id, record.task_id, buffer)
}

async function compactLegacyAttachmentPayloads(db: DbState): Promise<void> {
  let changed = false
  for (const attachment of db.taskAttachments) {
    if (!attachment.data_base64) continue
    const existing = await idbGetAttachmentRow(attachment.id)
    if (!existing?.data && !existing?.handle) {
      await migrateLegacyAttachment(attachment)
    }
    delete attachment.data_base64
    changed = true
  }
  if (changed) saveDb(db)
}

async function saveDbSafely(db: DbState): Promise<void> {
  try {
    saveDb(db)
  } catch {
    await compactLegacyAttachmentPayloads(db)
    saveDb(db)
  }
}

function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.status !== b.status) return a.status.localeCompare(b.status)
    const aDate = a.start_at ?? a.due_date ?? ''
    const bDate = b.start_at ?? b.due_date ?? ''
    if (!aDate && bDate) return 1
    if (aDate && !bDate) return -1
    if (aDate !== bDate) return aDate.localeCompare(bDate)
    return b.id - a.id
  })
}

function textFromArrayBuffer(data: ArrayBuffer): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(data))
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function parseEmailBuffer(fileName: string, data: ArrayBuffer): { subject: string; sender: string; received_at: string | null; body_text: string } {
  const ext = fileName.split('.').pop()?.toLowerCase()
  if (ext === 'msg') {
    const reader = new MsgReader(new Uint8Array(data))
    const parsed = reader.getFileData()
    const senderName = parsed.senderName ?? ''
    const senderEmail = parsed.senderEmail ?? parsed.senderSmtpAddress ?? ''
    const sender = senderName && senderEmail ? `${senderName} <${senderEmail}>` : senderName || senderEmail || 'Unknown'
    let body = parsed.body ?? ''
    if (!body && parsed.bodyHtml) body = htmlToText(String(parsed.bodyHtml))
    const receivedRaw = parsed.messageDeliveryTime ?? parsed.clientSubmitTime ?? null
    const received = receivedRaw ? new Date(receivedRaw) : null
    return {
      subject: parsed.subject ?? '(no subject)',
      sender,
      received_at: received && !Number.isNaN(received.getTime()) ? received.toISOString() : null,
      body_text: body
    }
  }

  const text = textFromArrayBuffer(data)
  if (ext === 'eml') {
    const [rawHeaders, ...rest] = text.split(/\r?\n\r?\n/)
    const body = rest.join('\n\n').trim()
    const getHeader = (name: string): string => {
      const line = rawHeaders
        .split(/\r?\n/)
        .find((l) => l.toLowerCase().startsWith(name.toLowerCase() + ':'))
      return line ? line.slice(line.indexOf(':') + 1).trim() : ''
    }
    const subject = getHeader('Subject') || '(no subject)'
    const sender = getHeader('From') || 'Unknown'
    const receivedRaw = getHeader('Date')
    const received = receivedRaw ? new Date(receivedRaw) : null
    return {
      subject,
      sender,
      received_at: received && !Number.isNaN(received.getTime()) ? received.toISOString() : null,
      body_text: body
    }
  }
  const subjectMatch = text.match(/subject[:\s]+(.+)/i)
  return {
    subject: subjectMatch?.[1]?.trim() || fileName.replace(/\.[^.]+$/, ''),
    sender: 'Unknown',
    received_at: null,
    body_text: text.slice(0, 10000)
  }
}

function parseIcsDate(value: string): string | null {
  const clean = value.trim().replace(/;VALUE=DATE:/, ':').split(':').pop() ?? ''
  // YYYYMMDDTHHmmssZ
  const z = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/)
  if (z) {
    const [, y, mo, d, h, mi, s] = z
    return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s))).toISOString()
  }
  // YYYYMMDDTHHmmss
  const local = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/)
  if (local) {
    const [, y, mo, d, h, mi, s] = local
    return new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)).toISOString()
  }
  // YYYYMMDD all-day
  const dayOnly = clean.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (dayOnly) {
    const [, y, mo, d] = dayOnly
    return new Date(Number(y), Number(mo) - 1, Number(d), 9, 0, 0).toISOString()
  }
  return null
}

function parseIcsEvents(raw: string): { subject: string; organizer: string; location: string; body: string; start_at: string; end_at: string }[] {
  const events: { subject: string; organizer: string; location: string; body: string; start_at: string; end_at: string }[] = []
  const chunks = raw.split('BEGIN:VEVENT').slice(1)
  for (const chunk of chunks) {
    const body = chunk.split('END:VEVENT')[0] ?? ''
    const line = (prefix: string): string =>
      body
        .split(/\r?\n/)
        .find((l) => l.toUpperCase().startsWith(prefix.toUpperCase())) ?? ''
    const summary = line('SUMMARY').split(':').slice(1).join(':').trim()
    const organizer = line('ORGANIZER').split(':').slice(1).join(':').trim()
    const location = line('LOCATION').split(':').slice(1).join(':').trim()
    const description = line('DESCRIPTION').split(':').slice(1).join(':').replace(/\\n/g, '\n').trim()
    const start = parseIcsDate(line('DTSTART'))
    const end = parseIcsDate(line('DTEND'))
    if (!start) continue
    const endSafe = end ?? new Date(new Date(start).getTime() + 30 * 60_000).toISOString()
    events.push({
      subject: summary || 'Outlook meeting',
      organizer,
      location,
      body: description,
      start_at: start,
      end_at: endSafe
    })
  }
  return events
}

function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.onchange = () => resolve(Array.from(input.files ?? []))
    input.click()
  })
}

export const webApi = {
  // Lists
  async getLists(): Promise<List[]> {
    return loadDb().lists.sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
  },
  async createList(name: string, color: string): Promise<List> {
    const db = loadDb()
    const list: List = { id: nextId(db, 'list'), name, color, sort_order: db.lists.length }
    db.lists.push(list)
    saveDb(db)
    return list
  },
  async updateList(id: number, name: string, color: string): Promise<List> {
    const db = loadDb()
    const list = db.lists.find((l) => l.id === id)
    if (!list) throw new Error('List not found')
    list.name = name
    list.color = color
    saveDb(db)
    return list
  },
  async deleteList(id: number): Promise<void> {
    const db = loadDb()
    db.lists = db.lists.filter((l) => l.id !== id)
    db.tasks = db.tasks.filter((t) => t.list_id !== id)
    db.taskEmails = db.taskEmails.filter((link) => db.tasks.some((t) => t.id === link.task_id))
    const removed = db.taskAttachments.filter((attachment) => !db.tasks.some((t) => t.id === attachment.task_id))
    db.taskAttachments = db.taskAttachments.filter((attachment) => db.tasks.some((t) => t.id === attachment.task_id))
    await saveDbSafely(db)
    await Promise.all(removed.map((attachment) => idbDeleteAttachment(attachment.id)))
  },

  // Tasks
  async getTasks(): Promise<Task[]> {
    return sortTasks(loadDb().tasks)
  },
  async createTask(input: NewTaskInput): Promise<Task> {
    const db = loadDb()
    const now = nowIso()
    const task: Task = {
      id: nextId(db, 'task'),
      list_id: input.list_id,
      parent_task_id: input.parent_task_id ?? null,
      title: input.title,
      notes: input.notes ?? '',
      labels: input.labels ?? '',
      due_date: input.due_date ?? (input.start_at ? input.start_at.slice(0, 10) : null),
      start_at: input.start_at ?? null,
      end_at: input.end_at ?? null,
      priority: input.priority ?? 'none',
      status: 'open',
      source_type: input.source_type ?? 'manual',
      source_id: input.source_id ?? null,
      created_at: now,
      completed_at: null
    }
    db.tasks.push(task)
    saveDb(db)
    return task
  },
  async updateTask(id: number, update: TaskUpdate): Promise<Task> {
    const db = loadDb()
    const task = db.tasks.find((t) => t.id === id)
    if (!task) throw new Error('Task not found')
    Object.assign(task, update)
    if (update.status) {
      task.completed_at = update.status === 'done' ? task.completed_at ?? nowIso() : null
    }
    saveDb(db)
    return task
  },
  async deleteTask(id: number): Promise<void> {
    const db = loadDb()
    const toDelete = new Set<number>([id])
    let changed = true
    while (changed) {
      changed = false
      for (const task of db.tasks) {
        if (task.parent_task_id && toDelete.has(task.parent_task_id) && !toDelete.has(task.id)) {
          toDelete.add(task.id)
          changed = true
        }
      }
    }
    db.tasks = db.tasks.filter((t) => !toDelete.has(t.id))
    db.notes = db.notes.map((note) => (note.task_id && toDelete.has(note.task_id) ? { ...note, task_id: null } : note))
    db.taskEmails = db.taskEmails.filter((link) => !toDelete.has(link.task_id))
    const removed = db.taskAttachments.filter((attachment) => toDelete.has(attachment.task_id))
    db.taskAttachments = db.taskAttachments.filter((attachment) => !toDelete.has(attachment.task_id))
    await saveDbSafely(db)
    await Promise.all(removed.map((attachment) => idbDeleteAttachment(attachment.id)))
  },
  async attachEmailToTask(taskId: number, emailId: number): Promise<void> {
    const db = loadDb()
    const task = db.tasks.find((t) => t.id === taskId)
    if (!task) throw new Error('Task not found')
    if (!db.emails.some((e) => e.id === emailId)) throw new Error('Email not found')
    if (!db.taskEmails.some((link) => link.task_id === taskId && link.email_id === emailId)) {
      db.taskEmails.push({ task_id: taskId, email_id: emailId, created_at: nowIso() })
    }
    task.source_type = 'email'
    task.source_id = emailId
    saveDb(db)
  },
  async removeEmailFromTask(taskId: number, emailId: number): Promise<void> {
    const db = loadDb()
    const task = db.tasks.find((t) => t.id === taskId)
    if (!task) throw new Error('Task not found')
    db.taskEmails = db.taskEmails.filter((link) => !(link.task_id === taskId && link.email_id === emailId))
    if (task.source_type === 'email' && task.source_id === emailId) {
      const replacement = db.taskEmails.find((link) => link.task_id === taskId)?.email_id ?? null
      if (replacement) {
        task.source_type = 'email'
        task.source_id = replacement
      } else {
        task.source_type = 'manual'
        task.source_id = null
      }
    }
    saveDb(db)
  },
  async getTaskLinkedEmails(taskId: number): Promise<Email[]> {
    const db = loadDb()
    const task = db.tasks.find((t) => t.id === taskId)
    if (!task) return []
    const ids = new Set<number>(db.taskEmails.filter((l) => l.task_id === taskId).map((l) => l.email_id))
    if (task.source_type === 'email' && task.source_id) ids.add(task.source_id)
    return db.emails.filter((e) => ids.has(e.id)).sort((a, b) => (b.received_at ?? '').localeCompare(a.received_at ?? ''))
  },
  async getNotes(): Promise<Note[]> {
    const db = loadDb()
    return [...db.notes].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '') || b.id - a.id)
  },
  async getTaskNotes(taskId: number): Promise<Note[]> {
    const notes = await this.getNotes()
    return notes.filter((note) => note.task_id === taskId)
  },
  async createNote(input: NewNoteInput): Promise<Note> {
    const db = loadDb()
    const now = nowIso()
    const note: Note = {
      id: nextId(db, 'note'),
      task_id: input.task_id ?? null,
      title: input.title ?? '',
      content: input.content ?? '',
      created_at: now,
      updated_at: now
    }
    db.notes.push(note)
    saveDb(db)
    return note
  },
  async updateNote(noteId: number, update: NoteUpdate): Promise<Note> {
    const db = loadDb()
    const note = db.notes.find((item) => item.id === noteId)
    if (!note) throw new Error('Note not found')
    Object.assign(note, update, { updated_at: nowIso() })
    saveDb(db)
    return note
  },
  async deleteNote(noteId: number): Promise<void> {
    const db = loadDb()
    db.notes = db.notes.filter((note) => note.id !== noteId)
    saveDb(db)
  },
  async addTaskAttachment(taskId: number, file: { name: string; data: ArrayBuffer; type?: string }): Promise<TaskAttachment> {
    const db = loadDb()
    const task = db.tasks.find((t) => t.id === taskId)
    if (!task) throw new Error('Task not found')
    const attachment: TaskAttachmentRecord = {
      id: nextId(db, 'attachment'),
      task_id: taskId,
      file_name: file.name,
      mime_type: file.type || 'application/octet-stream',
      size_bytes: file.data.byteLength,
      storage_mode: 'stored',
      created_at: nowIso()
    }
    try {
      await idbPutAttachment(attachment.id, taskId, file.data)
      db.taskAttachments.push(attachment)
      await saveDbSafely(db)
    } catch (err) {
      throw new Error(
        err instanceof Error && err.message
          ? err.message
          : 'Could not save attachment. Browser storage quota may be full.'
      )
    }
    return attachment
  },
  async addTaskAttachmentLink(
    taskId: number,
    payload: { name: string; type?: string; size?: number; handle: FileSystemFileHandle }
  ): Promise<TaskAttachment> {
    const db = loadDb()
    const task = db.tasks.find((t) => t.id === taskId)
    if (!task) throw new Error('Task not found')
    const attachment: TaskAttachmentRecord = {
      id: nextId(db, 'attachment'),
      task_id: taskId,
      file_name: payload.name,
      mime_type: payload.type || 'application/octet-stream',
      size_bytes: payload.size ?? 0,
      storage_mode: 'link',
      created_at: nowIso()
    }
    try {
      await idbPutAttachmentHandle(attachment.id, taskId, payload.handle)
      db.taskAttachments.push(attachment)
      await saveDbSafely(db)
    } catch (err) {
      throw new Error(
        err instanceof Error && err.message ? err.message : 'Could not save linked file reference.'
      )
    }
    return attachment
  },
  async getTaskAttachments(taskId: number): Promise<TaskAttachment[]> {
    const db = loadDb()
    return db.taskAttachments.filter((a) => a.task_id === taskId).sort((a, b) => b.id - a.id)
  },
  async getTaskAttachmentData(attachmentId: number): Promise<{ name: string; type: string; data: ArrayBuffer }> {
    const db = loadDb()
    const attachment = db.taskAttachments.find((a) => a.id === attachmentId)
    if (!attachment) throw new Error('Attachment not found')
    let row = await idbGetAttachmentRow(attachmentId)
    if (!row?.data && !row?.handle && attachment.data_base64) {
      await migrateLegacyAttachment(attachment)
      delete attachment.data_base64
      attachment.storage_mode = 'stored'
      await saveDbSafely(db)
      row = await idbGetAttachmentRow(attachmentId)
    }
    let data: ArrayBuffer | null = row?.data ?? null
    if (!data && row?.handle) {
      try {
        const handleAny = row.handle as unknown as {
          queryPermission?: (descriptor: { mode: 'read' }) => Promise<'granted' | 'denied' | 'prompt'>
          requestPermission?: (descriptor: { mode: 'read' }) => Promise<'granted' | 'denied' | 'prompt'>
          getFile: () => Promise<File>
        }
        if (handleAny.queryPermission && handleAny.requestPermission) {
          const permission = await handleAny.queryPermission({ mode: 'read' })
          if (permission !== 'granted') {
            const requested = await handleAny.requestPermission({ mode: 'read' })
            if (requested !== 'granted') throw new Error('Permission denied to read linked file.')
          }
        }
        const file = await handleAny.getFile()
        data = await file.arrayBuffer()
      } catch (err) {
        throw new Error(
          err instanceof Error && err.message ? err.message : 'Linked file is unavailable. Re-link the file and try again.'
        )
      }
    }
    if (!data) throw new Error('Attachment data is missing')
    return {
      name: attachment.file_name,
      type: attachment.mime_type || 'application/octet-stream',
      data
    }
  },
  async deleteTaskAttachment(attachmentId: number): Promise<void> {
    const db = loadDb()
    db.taskAttachments = db.taskAttachments.filter((a) => a.id !== attachmentId)
    await saveDbSafely(db)
    await idbDeleteAttachment(attachmentId)
  },

  // Settings
  async getSettings(): Promise<AppSettings> {
    return loadDb().settings
  },
  async setApiKey(_provider: 'openai' | 'anthropic', _key: string): Promise<AppSettings> {
    return loadDb().settings
  },
  async updateSettings(update: SettingsUpdate): Promise<AppSettings> {
    const db = loadDb()
    db.settings = { ...db.settings, ...update, model: update.model ?? db.settings.model }
    saveDb(db)
    return db.settings
  },
  async listOllamaModels(): Promise<{ models: string[]; error?: string }> {
    return { models: [], error: 'Not available in static web mode.' }
  },

  // Emails
  async getEmails(): Promise<Email[]> {
    const db = loadDb()
    return [...db.emails].sort((a, b) => (b.received_at ?? '').localeCompare(a.received_at ?? '') || b.id - a.id)
  },
  async importEmailFiles(files: { name: string; data: ArrayBuffer }[]): Promise<EmailImportResult> {
    const db = loadDb()
    const imported: Email[] = []
    const errors: string[] = []
    for (const file of files) {
      try {
        const parsed = parseEmailBuffer(file.name, file.data)
        const email: Email = {
          id: nextId(db, 'email'),
          subject: parsed.subject,
          sender: parsed.sender,
          received_at: parsed.received_at,
          body_text: parsed.body_text,
          raw_path: null,
          ai_summary: null,
          created_at: nowIso()
        }
        db.emails.push(email)
        imported.push(email)
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    saveDb(db)
    return { imported, errors }
  },
  async importFromOutlook(): Promise<EmailImportResult> {
    const files = await pickFiles('.eml,.msg', true)
    const payload = await Promise.all(files.map(async (f) => ({ name: f.name, data: await f.arrayBuffer() })))
    return this.importEmailFiles(payload)
  },
  async analyzeEmail(_emailId: number): Promise<ExtractedItem[]> {
    return []
  },
  async deleteEmail(id: number): Promise<void> {
    const db = loadDb()
    db.emails = db.emails.filter((e) => e.id !== id)
    db.taskEmails = db.taskEmails.filter((link) => link.email_id !== id)
    db.tasks = db.tasks.map((task) =>
      task.source_type === 'email' && task.source_id === id ? { ...task, source_type: 'manual', source_id: null } : task
    )
    saveDb(db)
  },
  async importMeetingsFromOutlook(): Promise<OutlookMeetingImportResult> {
    const files = await pickFiles('.ics,text/calendar', true)
    const db = loadDb()
    const defaultList = db.lists[0]
    if (!defaultList) return { imported: 0, errors: ['No task list available'] }
    let imported = 0
    const errors: string[] = []
    for (const file of files) {
      try {
        const text = await file.text()
        for (const event of parseIcsEvents(text)) {
          const task: Task = {
            id: nextId(db, 'task'),
            list_id: defaultList.id,
            parent_task_id: null,
            title: event.subject,
            notes: [event.organizer ? `Organizer: ${event.organizer}` : '', event.location ? `Location: ${event.location}` : '', event.body]
              .filter(Boolean)
              .join('\n\n'),
            labels: 'meeting,outlook',
            due_date: event.start_at.slice(0, 10),
            start_at: event.start_at,
            end_at: event.end_at,
            priority: 'none',
            status: 'open',
            source_type: 'meeting',
            source_id: null,
            created_at: nowIso(),
            completed_at: null
          }
          db.tasks.push(task)
          imported += 1
        }
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    saveDb(db)
    return { imported, errors }
  },

  // Meetings (not available on static hosting)
  async getMeetings(): Promise<Meeting[]> {
    return []
  },
  async startMeeting(_title: string): Promise<Meeting> {
    throw new Error('Meeting recording is not available in static web mode.')
  },
  async appendMeetingChunk(_meetingId: number, _index: number, _data: ArrayBuffer, _format: 'webm' | 'wav'): Promise<void> {},
  async finalizeMeeting(_meetingId: number, _durationSeconds: number): Promise<Meeting> {
    throw new Error('Meeting processing is not available in static web mode.')
  },
  async retryMeetingProcessing(_meetingId: number): Promise<Meeting> {
    throw new Error('Meeting processing is not available in static web mode.')
  },
  async discardMeeting(_meetingId: number): Promise<void> {},
  onMeetingProgress(_callback: (progress: MeetingProgress) => void): () => void {
    return () => {}
  },

  // Extracted items (removed in web mode)
  async getPendingExtracted(_sourceType?: string, _sourceId?: number): Promise<ExtractedItem[]> {
    return []
  },
  async acceptExtracted(_items: AcceptItemInput[]): Promise<Task[]> {
    return []
  },
  async dismissExtracted(_id: number): Promise<void> {},

  // Search
  async searchAll(query: string): Promise<SearchResults> {
    const db = loadDb()
    const q = query.trim().toLowerCase()
    if (!q) return { tasks: [], emails: [], meetings: [] }
    return {
      tasks: db.tasks.filter((t) => `${t.title}\n${t.notes}\n${t.labels}`.toLowerCase().includes(q)).slice(0, 25),
      emails: db.emails.filter((e) => `${e.subject}\n${e.sender}\n${e.body_text}`.toLowerCase().includes(q)).slice(0, 25),
      meetings: []
    }
  }
}

