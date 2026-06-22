export type Priority = 'none' | 'low' | 'medium' | 'high'
export type TaskStatus = 'open' | 'done'
export type SourceType = 'manual' | 'email' | 'meeting'

export interface List {
  id: number
  name: string
  color: string
  sort_order: number
}

export interface Task {
  id: number
  list_id: number
  parent_task_id: number | null
  title: string
  notes: string
  labels: string
  due_date: string | null
  start_at: string | null
  end_at: string | null
  priority: Priority
  status: TaskStatus
  source_type: SourceType
  source_id: number | null
  created_at: string
  completed_at: string | null
}

export interface Email {
  id: number
  subject: string
  sender: string
  received_at: string | null
  body_text: string
  raw_path: string | null
  ai_summary: string | null
  created_at: string
}

export type MeetingStatus = 'recording' | 'processing' | 'ready' | 'error'

export interface Meeting {
  id: number
  title: string
  started_at: string
  duration_seconds: number
  audio_dir: string | null
  transcript: string | null
  ai_summary: string | null
  status: MeetingStatus
  error_message: string | null
  created_at: string
}

export type ExtractedStatus = 'pending' | 'accepted' | 'dismissed'

export interface ExtractedItem {
  id: number
  source_type: SourceType
  source_id: number
  title: string
  details: string
  owner: string
  suggested_due_date: string | null
  status: ExtractedStatus
  created_at: string
}

export interface NewTaskInput {
  list_id: number
  parent_task_id?: number | null
  title: string
  notes?: string
  labels?: string
  due_date?: string | null
  start_at?: string | null
  end_at?: string | null
  priority?: Priority
  source_type?: SourceType
  source_id?: number | null
}

export interface TaskUpdate {
  title?: string
  notes?: string
  labels?: string
  due_date?: string | null
  start_at?: string | null
  end_at?: string | null
  priority?: Priority
  status?: TaskStatus
  list_id?: number
  source_type?: SourceType
  source_id?: number | null
}

export interface AcceptItemInput {
  extracted_id: number
  list_id: number
  title: string
  notes: string
  due_date: string | null
  priority: Priority
}

export interface SearchResults {
  tasks: Task[]
  emails: Email[]
  meetings: Meeting[]
}

export type AiProvider = 'openai' | 'anthropic' | 'ollama'
export type TranscriptionMode = 'openai' | 'local'

export interface AppSettings {
  provider: AiProvider
  model: string
  hasOpenAIKey: boolean
  hasAnthropicKey: boolean
  ollamaUrl: string
  transcription: TranscriptionMode
  whisperExePath: string
  whisperModelPath: string
}

export interface SettingsUpdate {
  provider?: AiProvider
  model?: string
  ollamaUrl?: string
  transcription?: TranscriptionMode
  whisperExePath?: string
  whisperModelPath?: string
}

export type AudioFormat = 'webm' | 'wav'

export interface MeetingProgress {
  meetingId: number
  stage: 'transcribing' | 'extracting' | 'done' | 'error'
  segment?: number
  totalSegments?: number
  message?: string
}

export interface EmailImportResult {
  imported: Email[]
  errors: string[]
}

export interface OutlookMeeting {
  subject: string
  organizer: string
  start_at: string
  end_at: string
  location: string
  body: string
}

export interface OutlookMeetingImportResult {
  imported: number
  errors: string[]
}

export interface TaskAttachment {
  id: number
  task_id: number
  file_name: string
  mime_type: string
  size_bytes: number
  storage_mode?: 'stored' | 'link'
  created_at: string
}

export interface Note {
  id: number
  task_id: number | null
  title: string
  content: string
  created_at: string
  updated_at: string
}

export interface NewNoteInput {
  task_id?: number | null
  title?: string
  content?: string
}

export interface NoteUpdate {
  task_id?: number | null
  title?: string
  content?: string
}
