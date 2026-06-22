import { app, safeStorage } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import type { AiProvider, AppSettings, SettingsUpdate, TranscriptionMode } from '../shared/types'

type KeyProvider = 'openai' | 'anthropic'

interface StoredSettings {
  provider: AiProvider
  models: Record<AiProvider, string>
  encryptedKeys: Partial<Record<KeyProvider, string | null>>
  ollamaUrl: string
  transcription: TranscriptionMode
  whisperExePath: string
  whisperModelPath: string
  /** Legacy fields from earlier versions */
  encryptedApiKey?: string | null
  model?: string
}

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-4-5',
  ollama: 'llama3.1'
}

const DEFAULTS: StoredSettings = {
  provider: 'openai',
  models: { ...DEFAULT_MODELS },
  encryptedKeys: {},
  ollamaUrl: 'http://localhost:11434',
  transcription: 'openai',
  whisperExePath: '',
  whisperModelPath: ''
}

function settingsPath(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}

function load(): StoredSettings {
  let stored: Partial<StoredSettings> = {}
  try {
    stored = JSON.parse(fs.readFileSync(settingsPath(), 'utf-8'))
  } catch {
    // first run
  }
  const merged: StoredSettings = {
    ...DEFAULTS,
    ...stored,
    models: { ...DEFAULT_MODELS, ...(stored.models ?? {}) },
    encryptedKeys: { ...(stored.encryptedKeys ?? {}) }
  }
  // Migrate legacy OpenAI-only settings
  if (stored.encryptedApiKey && !merged.encryptedKeys.openai) {
    merged.encryptedKeys.openai = stored.encryptedApiKey
  }
  if (stored.model && !stored.models) {
    merged.models.openai = stored.model
  }
  delete merged.encryptedApiKey
  delete merged.model
  return merged
}

function save(settings: StoredSettings): void {
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2))
}

export function updateSettings(update: SettingsUpdate): void {
  const s = load()
  if (update.provider !== undefined) s.provider = update.provider
  if (update.model !== undefined) s.models[s.provider] = update.model
  if (update.ollamaUrl !== undefined) s.ollamaUrl = update.ollamaUrl.replace(/\/+$/, '')
  if (update.transcription !== undefined) s.transcription = update.transcription
  if (update.whisperExePath !== undefined) s.whisperExePath = update.whisperExePath
  if (update.whisperModelPath !== undefined) s.whisperModelPath = update.whisperModelPath
  save(s)
}

export function getProvider(): AiProvider {
  return load().provider
}

export function getModel(provider?: AiProvider): string {
  const s = load()
  return s.models[provider ?? s.provider]
}

export function getOllamaUrl(): string {
  return load().ollamaUrl
}

export function getTranscription(): TranscriptionMode {
  return load().transcription
}

export function getWhisperPaths(): { exe: string; model: string } {
  const s = load()
  return { exe: s.whisperExePath, model: s.whisperModelPath }
}

function encrypt(key: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    return safeStorage.encryptString(key).toString('base64')
  }
  return 'plain:' + Buffer.from(key, 'utf-8').toString('base64')
}

function decrypt(stored: string): string | null {
  try {
    if (stored.startsWith('plain:')) {
      return Buffer.from(stored.slice(6), 'base64').toString('utf-8')
    }
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch {
    return null
  }
}

export function setApiKey(provider: KeyProvider, key: string): void {
  const s = load()
  s.encryptedKeys[provider] = key ? encrypt(key) : null
  save(s)
}

export function getApiKey(provider: KeyProvider): string | null {
  const stored = load().encryptedKeys[provider]
  return stored ? decrypt(stored) : null
}

export function getAppSettings(): AppSettings {
  const s = load()
  return {
    provider: s.provider,
    model: s.models[s.provider],
    hasOpenAIKey: !!s.encryptedKeys.openai,
    hasAnthropicKey: !!s.encryptedKeys.anthropic,
    ollamaUrl: s.ollamaUrl,
    transcription: s.transcription,
    whisperExePath: s.whisperExePath,
    whisperModelPath: s.whisperModelPath
  }
}
