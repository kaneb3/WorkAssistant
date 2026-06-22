import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { getApiKey, getModel, getOllamaUrl, getProvider, getTranscription, getWhisperPaths } from './settings'

export interface ExtractionItem {
  title: string
  details: string
  owner: string
  suggested_due_date: string | null
}

export interface ExtractionResult {
  summary: string
  action_items: ExtractionItem[]
}

function requireKey(provider: 'openai' | 'anthropic'): string {
  const key = getApiKey(provider)
  if (!key) {
    const name = provider === 'openai' ? 'OpenAI' : 'Anthropic'
    throw new Error(`No ${name} API key configured. Add one in Settings.`)
  }
  return key
}

async function chatOpenAI(systemPrompt: string, userContent: string): Promise<string> {
  const key = requireKey('openai')
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`
    },
    body: JSON.stringify({
      model: getModel('openai'),
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent }
      ]
    })
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`OpenAI request failed (${res.status}): ${body.slice(0, 500)}`)
  }
  const data = (await res.json()) as { choices: { message: { content: string } }[] }
  return data.choices?.[0]?.message?.content ?? '{}'
}

async function chatAnthropic(systemPrompt: string, userContent: string): Promise<string> {
  const key = requireKey('anthropic')
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: getModel('anthropic'),
      max_tokens: 4096,
      temperature: 0.2,
      system: systemPrompt,
      messages: [{ role: 'user', content: userContent }]
    })
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Anthropic request failed (${res.status}): ${body.slice(0, 500)}`)
  }
  const data = (await res.json()) as { content: { type: string; text?: string }[] }
  return data.content?.find((c) => c.type === 'text')?.text ?? '{}'
}

async function chatOllama(systemPrompt: string, userContent: string): Promise<string> {
  const url = getOllamaUrl()
  let res: Response
  try {
    res = await fetch(`${url}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: getModel('ollama'),
        stream: false,
        format: 'json',
        options: { temperature: 0.2 },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent }
        ]
      })
    })
  } catch {
    throw new Error(`Could not reach Ollama at ${url}. Is Ollama installed and running? (See README for setup.)`)
  }
  if (!res.ok) {
    const body = await res.text()
    if (res.status === 404 && body.includes('not found')) {
      throw new Error(
        `Ollama doesn't have the model "${getModel('ollama')}". Run: ollama pull ${getModel('ollama')}`
      )
    }
    throw new Error(`Ollama request failed (${res.status}): ${body.slice(0, 500)}`)
  }
  const data = (await res.json()) as { message?: { content?: string } }
  return data.message?.content ?? '{}'
}

export async function listOllamaModels(): Promise<{ models: string[]; error?: string }> {
  const url = getOllamaUrl()
  try {
    const res = await fetch(`${url}/api/tags`)
    if (!res.ok) return { models: [], error: `Ollama responded with status ${res.status}` }
    const data = (await res.json()) as { models?: { name: string }[] }
    return { models: (data.models ?? []).map((m) => m.name) }
  } catch {
    return { models: [], error: `Could not reach Ollama at ${url}. Is it running?` }
  }
}

/** Strip markdown code fences some models wrap around JSON output */
function extractJson(text: string): string {
  const trimmed = text.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/)
  if (fenced) return fenced[1]
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start !== -1 && end > start) return trimmed.slice(start, end + 1)
  return trimmed
}

async function chatJson(systemPrompt: string, userContent: string): Promise<ExtractionResult> {
  const provider = getProvider()
  const raw =
    provider === 'anthropic'
      ? await chatAnthropic(systemPrompt, userContent)
      : provider === 'ollama'
        ? await chatOllama(systemPrompt, userContent)
        : await chatOpenAI(systemPrompt, userContent)

  let parsed: Partial<ExtractionResult>
  try {
    parsed = JSON.parse(extractJson(raw))
  } catch {
    throw new Error('AI returned invalid JSON. Try again.')
  }
  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary : '',
    action_items: Array.isArray(parsed.action_items)
      ? parsed.action_items
          .filter((i) => i && typeof i.title === 'string' && i.title.trim().length > 0)
          .map((i) => ({
            title: String(i.title).trim(),
            details: typeof i.details === 'string' ? i.details : '',
            owner: typeof i.owner === 'string' ? i.owner : '',
            suggested_due_date:
              typeof i.suggested_due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(i.suggested_due_date)
                ? i.suggested_due_date
                : null
          }))
      : []
  }
}

const TODAY = (): string => new Date().toISOString().slice(0, 10)

const JSON_SHAPE = `{
  "summary": "...",
  "action_items": [
    {
      "title": "short imperative action, max 12 words",
      "details": "any helpful context, deadlines or links",
      "owner": "who should do it (usually 'me' for the user, or a name)",
      "suggested_due_date": "YYYY-MM-DD or null if no date is implied"
    }
  ]
}`

export async function extractFromEmail(email: {
  subject: string
  sender: string
  received_at: string | null
  body_text: string
}): Promise<ExtractionResult> {
  const system = `You are an assistant that reads work emails and extracts actionable items for the recipient.
Today's date is ${TODAY()}.
Respond ONLY with a JSON object of this shape (for "summary", write a 2-3 sentence summary of the email):
${JSON_SHAPE}
Only include genuinely actionable items. If the email needs no action, return an empty action_items array.
Do not wrap the JSON in markdown fences or add any other text.`

  const body = email.body_text.length > 16000 ? email.body_text.slice(0, 16000) + '\n[truncated]' : email.body_text
  const user = `From: ${email.sender}\nSubject: ${email.subject}\nReceived: ${email.received_at ?? 'unknown'}\n\n${body}`
  return chatJson(system, user)
}

export async function extractFromTranscript(title: string, transcript: string): Promise<ExtractionResult> {
  const system = `You are an assistant that reads meeting transcripts and extracts the key outcomes.
Today's date is ${TODAY()}.
Respond ONLY with a JSON object of this shape (for "summary", concisely cover the key points discussed and decisions made):
${JSON_SHAPE}
Focus on concrete commitments, follow-ups and decisions. Ignore small talk.
Do not wrap the JSON in markdown fences or add any other text.`

  const text = transcript.length > 60000 ? transcript.slice(0, 60000) + '\n[truncated]' : transcript
  return chatJson(system, `Meeting: ${title}\n\nTranscript:\n${text}`)
}

// ---------- Transcription ----------

async function transcribeWithOpenAI(filePath: string): Promise<string> {
  const key = getApiKey('openai')
  if (!key) {
    throw new Error(
      'Cloud transcription uses OpenAI Whisper, which needs an OpenAI API key. Add one in Settings, or switch to local transcription.'
    )
  }
  const buffer = fs.readFileSync(filePath)
  const mime = filePath.endsWith('.wav') ? 'audio/wav' : 'audio/webm'
  const form = new FormData()
  form.append('model', 'whisper-1')
  form.append('response_format', 'text')
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mime }), path.basename(filePath))

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Transcription failed (${res.status}): ${body.slice(0, 500)}`)
  }
  return (await res.text()).trim()
}

function transcribeWithWhisperCpp(filePath: string): Promise<string> {
  const { exe, model } = getWhisperPaths()
  if (!exe || !fs.existsSync(exe)) {
    throw new Error('whisper.cpp executable not found. Set the path to whisper-cli.exe in Settings (see README).')
  }
  if (!model || !fs.existsSync(model)) {
    throw new Error('Whisper model file not found. Set the path to the .bin model file in Settings (see README).')
  }
  if (!filePath.endsWith('.wav')) {
    throw new Error(
      'This recording was made in cloud format (.webm). Local whisper.cpp needs .wav recordings — recordings made while local transcription is selected use .wav automatically. Transcribe this one with OpenAI instead, or re-record.'
    )
  }
  return new Promise((resolve, reject) => {
    execFile(
      exe,
      ['-m', model, '-f', filePath, '-nt', '-np', '-l', 'auto'],
      { timeout: 30 * 60 * 1000, maxBuffer: 64 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`whisper.cpp failed: ${err.message}\n${String(stderr).slice(0, 300)}`))
          return
        }
        resolve(stdout.replace(/\r/g, '').trim())
      }
    )
  })
}

export async function transcribeAudioFile(filePath: string): Promise<string> {
  if (getTranscription() === 'local') {
    return transcribeWithWhisperCpp(filePath)
  }
  return transcribeWithOpenAI(filePath)
}
