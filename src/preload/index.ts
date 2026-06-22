import { contextBridge, ipcRenderer } from 'electron'
import type {
  AcceptItemInput,
  AppSettings,
  AudioFormat,
  SettingsUpdate,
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
  SearchResults,
  Task,
  TaskAttachment,
  TaskUpdate,
  OutlookMeetingImportResult
} from '../shared/types'

const api = {
  // Lists
  getLists: (): Promise<List[]> => ipcRenderer.invoke('lists:getAll'),
  createList: (name: string, color: string): Promise<List> => ipcRenderer.invoke('lists:create', name, color),
  updateList: (id: number, name: string, color: string): Promise<List> =>
    ipcRenderer.invoke('lists:update', id, name, color),
  deleteList: (id: number): Promise<void> => ipcRenderer.invoke('lists:delete', id),

  // Tasks
  getTasks: (): Promise<Task[]> => ipcRenderer.invoke('tasks:getAll'),
  createTask: (input: NewTaskInput): Promise<Task> => ipcRenderer.invoke('tasks:create', input),
  updateTask: (id: number, update: TaskUpdate): Promise<Task> => ipcRenderer.invoke('tasks:update', id, update),
  deleteTask: (id: number): Promise<void> => ipcRenderer.invoke('tasks:delete', id),
  attachEmailToTask: (taskId: number, emailId: number): Promise<void> => ipcRenderer.invoke('tasks:attachEmail', taskId, emailId),
  removeEmailFromTask: (taskId: number, emailId: number): Promise<void> => ipcRenderer.invoke('tasks:detachEmail', taskId, emailId),
  getTaskLinkedEmails: (taskId: number): Promise<Email[]> => ipcRenderer.invoke('tasks:getLinkedEmails', taskId),
  addTaskAttachment: (
    taskId: number,
    file: { name: string; data: ArrayBuffer; type?: string }
  ): Promise<TaskAttachment> => ipcRenderer.invoke('tasks:addAttachment', taskId, file),
  getTaskAttachments: (taskId: number): Promise<TaskAttachment[]> => ipcRenderer.invoke('tasks:getAttachments', taskId),
  getTaskAttachmentData: (attachmentId: number): Promise<{ name: string; type: string; data: ArrayBuffer }> =>
    ipcRenderer.invoke('tasks:getAttachmentData', attachmentId),
  deleteTaskAttachment: (attachmentId: number): Promise<void> => ipcRenderer.invoke('tasks:deleteAttachment', attachmentId),
  getNotes: (): Promise<Note[]> => ipcRenderer.invoke('notes:getAll'),
  getTaskNotes: (taskId: number): Promise<Note[]> => ipcRenderer.invoke('notes:getByTask', taskId),
  createNote: (input: NewNoteInput): Promise<Note> => ipcRenderer.invoke('notes:create', input),
  updateNote: (noteId: number, update: NoteUpdate): Promise<Note> => ipcRenderer.invoke('notes:update', noteId, update),
  deleteNote: (noteId: number): Promise<void> => ipcRenderer.invoke('notes:delete', noteId),

  // Settings
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
  setApiKey: (provider: 'openai' | 'anthropic', key: string): Promise<AppSettings> =>
    ipcRenderer.invoke('settings:setApiKey', provider, key),
  updateSettings: (update: SettingsUpdate): Promise<AppSettings> => ipcRenderer.invoke('settings:update', update),
  listOllamaModels: (): Promise<{ models: string[]; error?: string }> => ipcRenderer.invoke('ollama:listModels'),

  // Emails
  getEmails: (): Promise<Email[]> => ipcRenderer.invoke('emails:getAll'),
  importEmailFiles: (files: { name: string; data: ArrayBuffer }[]): Promise<EmailImportResult> =>
    ipcRenderer.invoke('emails:importBuffers', files),
  importFromOutlook: (): Promise<EmailImportResult> => ipcRenderer.invoke('emails:importFromOutlook'),
  analyzeEmail: (emailId: number): Promise<ExtractedItem[]> => ipcRenderer.invoke('emails:analyze', emailId),
  deleteEmail: (id: number): Promise<void> => ipcRenderer.invoke('emails:delete', id),
  importMeetingsFromOutlook: (): Promise<OutlookMeetingImportResult> => ipcRenderer.invoke('meetings:importFromOutlook'),

  // Meetings
  getMeetings: (): Promise<Meeting[]> => ipcRenderer.invoke('meetings:getAll'),
  startMeeting: (title: string): Promise<Meeting> => ipcRenderer.invoke('meetings:start', title),
  appendMeetingChunk: (meetingId: number, index: number, data: ArrayBuffer, format: AudioFormat): Promise<void> =>
    ipcRenderer.invoke('meetings:appendChunk', meetingId, index, data, format),
  finalizeMeeting: (meetingId: number, durationSeconds: number): Promise<Meeting> =>
    ipcRenderer.invoke('meetings:finalize', meetingId, durationSeconds),
  retryMeetingProcessing: (meetingId: number): Promise<Meeting> =>
    ipcRenderer.invoke('meetings:retryProcessing', meetingId),
  discardMeeting: (meetingId: number): Promise<void> => ipcRenderer.invoke('meetings:discard', meetingId),
  onMeetingProgress: (callback: (progress: MeetingProgress) => void): (() => void) => {
    const listener = (_e: unknown, progress: MeetingProgress): void => callback(progress)
    ipcRenderer.on('meetings:progress', listener)
    return () => ipcRenderer.removeListener('meetings:progress', listener)
  },

  // Extracted items
  getPendingExtracted: (sourceType?: string, sourceId?: number): Promise<ExtractedItem[]> =>
    ipcRenderer.invoke('extracted:getPending', sourceType, sourceId),
  acceptExtracted: (items: AcceptItemInput[]): Promise<Task[]> => ipcRenderer.invoke('extracted:accept', items),
  dismissExtracted: (id: number): Promise<void> => ipcRenderer.invoke('extracted:dismiss', id),

  // Search
  searchAll: (query: string): Promise<SearchResults> => ipcRenderer.invoke('search:all', query)
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
