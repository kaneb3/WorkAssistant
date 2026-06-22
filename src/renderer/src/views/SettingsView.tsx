import React, { useEffect, useState } from 'react'
import type { AiProvider } from '../../../shared/types'
import { useStore } from '../store'

const CLOUD_MODELS: Record<'openai' | 'anthropic', string[]> = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  anthropic: ['claude-haiku-4-5', 'claude-sonnet-4-5', 'claude-opus-4-1']
}

const PROVIDER_LABEL: Record<AiProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  ollama: 'Ollama (local)'
}

function KeyField({ provider }: { provider: 'openai' | 'anthropic' }): React.JSX.Element {
  const { settings, refreshSettings, toast } = useStore()
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)

  const hasKey = provider === 'openai' ? settings.hasOpenAIKey : settings.hasAnthropicKey
  const label = PROVIDER_LABEL[provider]

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      await window.api.setApiKey(provider, key.trim())
      setKey('')
      await refreshSettings()
      toast(key.trim() ? `${label} key saved (stored encrypted on this machine)` : `${label} key removed`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="row" style={{ marginTop: 8 }}>
      <span style={{ width: 90, fontSize: 13.5 }}>{label}</span>
      <input
        type="password"
        style={{ flex: 1 }}
        placeholder={hasKey ? 'Key saved — enter a new one to replace' : provider === 'openai' ? 'sk-…' : 'sk-ant-…'}
        value={key}
        onChange={(e) => setKey(e.target.value)}
      />
      <span
        className="pill"
        style={{
          background: hasKey ? 'rgba(52,199,89,0.12)' : 'var(--surface-2)',
          color: hasKey ? '#248a3d' : 'var(--text-faint)'
        }}
      >
        {hasKey ? 'saved' : 'none'}
      </span>
      <button className="primary" disabled={saving || (!key.trim() && !hasKey)} onClick={() => void save()}>
        {key.trim() ? 'Save' : 'Remove'}
      </button>
    </div>
  )
}

function OllamaSection(): React.JSX.Element {
  const { settings, refreshSettings, toast } = useStore()
  const [url, setUrl] = useState(settings.ollamaUrl)
  const [models, setModels] = useState<string[]>([])
  const [status, setStatus] = useState<'unknown' | 'ok' | 'error'>('unknown')
  const [statusMessage, setStatusMessage] = useState('')

  const refreshModels = async (): Promise<void> => {
    const result = await window.api.listOllamaModels()
    if (result.error) {
      setStatus('error')
      setStatusMessage(result.error)
      setModels([])
    } else {
      setStatus('ok')
      setStatusMessage(`Connected — ${result.models.length} model${result.models.length === 1 ? '' : 's'} installed`)
      setModels(result.models)
    }
  }

  useEffect(() => {
    void refreshModels()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const saveUrl = async (): Promise<void> => {
    await window.api.updateSettings({ ollamaUrl: url.trim() })
    await refreshSettings()
    await refreshModels()
    toast('Ollama address saved')
  }

  const changeModel = async (model: string): Promise<void> => {
    await window.api.updateSettings({ model })
    await refreshSettings()
  }

  return (
    <div style={{ marginTop: 12 }}>
      <div className="row">
        <span style={{ width: 90, fontSize: 13.5 }}>Address</span>
        <input type="text" style={{ flex: 1 }} value={url} onChange={(e) => setUrl(e.target.value)} />
        <button onClick={() => void saveUrl()}>Save</button>
        <button className="ghost" onClick={() => void refreshModels()}>
          Refresh
        </button>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <span style={{ width: 90, fontSize: 13.5 }}>Model</span>
        {models.length > 0 ? (
          <select value={settings.model} onChange={(e) => void changeModel(e.target.value)}>
            {!models.includes(settings.model) && <option value={settings.model}>{settings.model}</option>}
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            style={{ flex: 1 }}
            value={settings.model}
            onChange={(e) => void changeModel(e.target.value)}
            placeholder="e.g. llama3.1"
          />
        )}
        <span className="faint" style={{ color: status === 'error' ? 'var(--red)' : undefined }}>
          {statusMessage}
        </span>
      </div>
    </div>
  )
}

function TranscriptionSection(): React.JSX.Element {
  const { settings, refreshSettings } = useStore()
  const [exePath, setExePath] = useState(settings.whisperExePath)
  const [modelPath, setModelPath] = useState(settings.whisperModelPath)

  useEffect(() => {
    setExePath(settings.whisperExePath)
    setModelPath(settings.whisperModelPath)
  }, [settings.whisperExePath, settings.whisperModelPath])

  const setMode = async (mode: 'openai' | 'local'): Promise<void> => {
    await window.api.updateSettings({ transcription: mode })
    await refreshSettings()
  }

  const savePaths = async (): Promise<void> => {
    await window.api.updateSettings({ whisperExePath: exePath.trim(), whisperModelPath: modelPath.trim() })
    await refreshSettings()
  }

  return (
    <div className="card">
      <h3>Meeting transcription</h3>
      <div className="row">
        <button
          className={settings.transcription === 'openai' ? 'primary' : 'ghost'}
          onClick={() => void setMode('openai')}
        >
          OpenAI Whisper (cloud)
        </button>
        <button
          className={settings.transcription === 'local' ? 'primary' : 'ghost'}
          onClick={() => void setMode('local')}
        >
          Local (whisper.cpp)
        </button>
      </div>
      {settings.transcription === 'openai' && (
        <div className="faint" style={{ marginTop: 10 }}>
          Meeting audio is uploaded to OpenAI for transcription. Needs an OpenAI API key.
        </div>
      )}
      {settings.transcription === 'local' && (
        <>
          <div className="faint" style={{ marginTop: 10 }}>
            Audio never leaves this computer. Recordings are made as .wav and transcribed by whisper.cpp — see the
            README for a 5-minute setup guide. Point the fields below at the extracted files:
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <span style={{ width: 90, fontSize: 13.5 }}>whisper-cli</span>
            <input
              type="text"
              style={{ flex: 1 }}
              placeholder="C:\tools\whisper\whisper-cli.exe"
              value={exePath}
              onChange={(e) => setExePath(e.target.value)}
            />
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <span style={{ width: 90, fontSize: 13.5 }}>Model file</span>
            <input
              type="text"
              style={{ flex: 1 }}
              placeholder="C:\tools\whisper\ggml-small.bin"
              value={modelPath}
              onChange={(e) => setModelPath(e.target.value)}
            />
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div className="spacer" />
            <button className="primary" onClick={() => void savePaths()}>
              Save paths
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export default function SettingsView(): React.JSX.Element {
  const { settings, refreshSettings } = useStore()

  const changeProvider = async (provider: AiProvider): Promise<void> => {
    await window.api.updateSettings({ provider })
    await refreshSettings()
  }

  const changeModel = async (model: string): Promise<void> => {
    await window.api.updateSettings({ model })
    await refreshSettings()
  }

  return (
    <div className="settings-form">
      <div className="card">
        <h3>API keys</h3>
        <div className="faint" style={{ marginBottom: 4 }}>
          Needed for the cloud providers. Keys are encrypted with Windows DPAPI and never leave this machine except to
          call the provider&apos;s API. Ollama runs locally and needs no key.
        </div>
        <KeyField provider="openai" />
        <KeyField provider="anthropic" />
      </div>

      <div className="card">
        <h3>AI provider for analysis</h3>
        <div className="faint" style={{ marginBottom: 10 }}>
          Used for extracting action items from emails and meeting transcripts. Ollama keeps everything on this
          computer.
        </div>
        <div className="row">
          {(['openai', 'anthropic', 'ollama'] as AiProvider[]).map((p) => (
            <button
              key={p}
              className={settings.provider === p ? 'primary' : 'ghost'}
              onClick={() => void changeProvider(p)}
            >
              {PROVIDER_LABEL[p]}
            </button>
          ))}
          <div className="spacer" />
          {settings.provider !== 'ollama' && (
            <select value={settings.model} onChange={(e) => void changeModel(e.target.value)}>
              {CLOUD_MODELS[settings.provider].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}
        </div>
        {settings.provider === 'ollama' && <OllamaSection />}
        {settings.provider === 'anthropic' && (
          <div className="faint" style={{ marginTop: 10 }}>
            Note: cloud meeting transcription uses OpenAI Whisper, so recording meetings needs an OpenAI key too — or
            switch transcription to local below.
          </div>
        )}
      </div>

      <TranscriptionSection />

      <div className="card">
        <h3>Privacy notes</h3>
        <div className="faint" style={{ lineHeight: 1.6 }}>
          All your tasks, emails, recordings and transcripts are stored locally on this computer. With a cloud provider
          (OpenAI / Anthropic), email bodies and meeting audio are sent to that provider only when you click an AI
          action. For full privacy choose Ollama as the provider and local transcription — then nothing ever leaves
          this machine. Check your company&apos;s policy before recording meetings.
        </div>
      </div>
    </div>
  )
}
