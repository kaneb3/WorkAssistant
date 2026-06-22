# Work Assistant

A local-first Windows desktop app that turns your emails and meetings into an organised to-do list.

## Features

- **Structured to-do lists** — multiple lists, subtasks, priorities, due dates, completed history
- **Timeline** — tasks grouped by Overdue / Today / Tomorrow / This week / Later, drag cards between columns to reschedule
- **Email ingestion** — drop `.msg` / `.eml` files onto the app, or click *Import selected email from Outlook* (classic Outlook must be running); AI extracts actionable bullet points, you review and accept them into your lists
- **Meeting recording** — records your microphone *and* the computer's audio (your Teams call), transcribes it with Whisper, then extracts action items, decisions and a summary
- **Review queue** — every AI suggestion is staged for review; nothing lands in your task list without your approval
- **Global search** — across tasks, emails and meeting transcripts
- **Local storage** — everything lives in a SQLite database on your machine; the only data that leaves is what's sent to the OpenAI API when you trigger an AI action

## Setup

```bash
npm install
npm run dev        # run in development
npm run dist       # build a Windows installer into release/
```

On first run, open **Settings** and choose your AI provider:

- **OpenAI** — paste an API key from platform.openai.com
- **Anthropic** — paste an API key from console.anthropic.com
- **Ollama (local)** — no key, nothing leaves your machine; see setup below

Keys are stored encrypted with Windows DPAPI via Electron `safeStorage`.

## Fully local AI (no data leaves your machine)

Two pieces: **Ollama** for the text analysis, and **whisper.cpp** for meeting transcription.

### 1. Ollama (email/transcript analysis)

1. Download and install Ollama from [ollama.com/download](https://ollama.com/download) (Windows installer, no admin needed).
2. Open a terminal and pull a model. Good starting points:
   ```bash
   ollama pull llama3.1        # solid all-rounder, ~4.7 GB
   ollama pull qwen2.5:7b      # alternative, good at structured output
   ```
3. Ollama runs in the background automatically (check the tray icon). It listens on `http://localhost:11434`.
4. In the app: **Settings → AI provider for analysis → Ollama (local)**. The model dropdown lists whatever you've pulled — hit *Refresh* if you pulled a model while the app was open.

If the app says it can't reach Ollama, start it manually (`ollama serve` in a terminal, or launch the Ollama app from the Start menu).

### 2. whisper.cpp (local meeting transcription)

1. Download the prebuilt Windows binaries: go to [github.com/ggml-org/whisper.cpp/releases](https://github.com/ggml-org/whisper.cpp/releases) and grab `whisper-bin-x64.zip` from the latest release.
2. Extract it somewhere permanent, e.g. `C:\tools\whisper\`. You should see `whisper-cli.exe` inside.
3. Download a model file (GGML format) from [huggingface.co/ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp/tree/main):
   - `ggml-base.bin` (~150 MB) — fast, okay quality
   - `ggml-small.bin` (~500 MB) — **recommended balance**
   - `ggml-medium.bin` (~1.5 GB) — better, slower
   Put it in the same folder.
4. In the app: **Settings → Meeting transcription → Local (whisper.cpp)**, then fill in the two paths:
   - whisper-cli: `C:\tools\whisper\whisper-cli.exe`
   - Model file: `C:\tools\whisper\ggml-small.bin`

Note: recordings made while *local* transcription is selected are saved as `.wav` (what whisper.cpp consumes); recordings made in *cloud* mode are `.webm` and can only be transcribed by the OpenAI API. Pick your mode before recording.

## Importing emails from Outlook

Outlook doesn't allow direct drag-and-drop of emails into other apps. Two options:

1. **One-click import** — select the email(s) in classic Outlook, then click *Import selected email from Outlook* in the Emails view.
2. **File drop** — drag the email from Outlook onto your desktop (creates a `.msg` file), then drop that file onto the app.

> The one-click import uses Outlook COM automation and requires classic Outlook. The "New Outlook" doesn't support COM — use file drop (.eml) there instead.

## Recording meetings

Click *Start recording* in the Meetings view before/during your Teams call. The app captures:

- your **microphone** (what you say)
- the **system audio** (what everyone else says)

Audio is saved locally in 10-minute segments, transcribed with Whisper when you stop, then summarised. **Always check your company's policy and let participants know before recording.**

## Where your data lives

`%APPDATA%/work-assistant/` — SQLite database, imported email files, and meeting audio.

## Tech

Electron + React + TypeScript + Vite (electron-vite), better-sqlite3, @kenjiuno/msgreader, mailparser, OpenAI API.
