import React, { useEffect, useRef, useState } from 'react'
import type { Meeting, MeetingProgress } from '../../../shared/types'
import { useStore } from '../store'
import { MeetingRecorder } from '../recorder'
import { formatDateTime, formatDuration } from '../dates'

export default function MeetingsView(): React.JSX.Element {
  const { toast, settings, openReview } = useStore()
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [title, setTitle] = useState('')
  const [recording, setRecording] = useState<{ meetingId: number; micOnly: boolean } | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [progress, setProgress] = useState<MeetingProgress | null>(null)
  const [pendingCounts, setPendingCounts] = useState<Record<number, number>>({})
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const recorderRef = useRef<MeetingRecorder | null>(null)

  const refresh = async (): Promise<void> => {
    const items = await window.api.getMeetings()
    setMeetings(items)
    const counts: Record<number, number> = {}
    for (const m of items.filter((m) => m.status === 'ready')) {
      const pending = await window.api.getPendingExtracted('meeting', m.id)
      if (pending.length > 0) counts[m.id] = pending.length
    }
    setPendingCounts(counts)
  }

  useEffect(() => {
    void refresh()
    const off = window.api.onMeetingProgress((p) => {
      setProgress(p)
      if (p.stage === 'done' || p.stage === 'error') {
        void refresh()
        if (p.stage === 'done') toast('Meeting processed — review the action items')
        if (p.stage === 'error') toast(`Meeting processing failed: ${p.message ?? 'unknown error'}`, 'error')
      }
    })
    return off
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!recording) return
    const id = window.setInterval(() => {
      setElapsed(recorderRef.current?.elapsedSeconds ?? 0)
    }, 1000)
    return () => window.clearInterval(id)
  }, [recording])

  const start = async (): Promise<void> => {
    try {
      const meeting = await window.api.startMeeting(title.trim() || `Meeting ${new Date().toLocaleString()}`)
      const recorder = new MeetingRecorder(meeting.id, settings.transcription === 'local' ? 'wav' : 'webm')
      const handles = await recorder.start()
      recorderRef.current = recorder
      setRecording({ meetingId: meeting.id, micOnly: handles.micOnly })
      setElapsed(0)
      if (handles.micOnly) {
        toast('Recording microphone only — system audio capture was not available', 'error')
      }
      await refresh()
    } catch (err) {
      toast(`Could not start recording: ${err instanceof Error ? err.message : String(err)}`, 'error')
    }
  }

  const stop = async (): Promise<void> => {
    const rec = recorderRef.current
    const active = recording
    if (!rec || !active) return
    setRecording(null)
    recorderRef.current = null
    try {
      const duration = await rec.stop()
      if (settings.transcription === 'openai' && !settings.hasOpenAIKey) {
        toast('Recording saved. Cloud transcription needs an OpenAI key — add one in Settings, then use Retry.', 'error')
      }
      setProgress({ meetingId: active.meetingId, stage: 'transcribing' })
      await window.api.finalizeMeeting(active.meetingId, duration)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      setTitle('')
      await refresh()
    }
  }

  const cancel = async (): Promise<void> => {
    const rec = recorderRef.current
    const active = recording
    if (!rec || !active) return
    setRecording(null)
    recorderRef.current = null
    await rec.stop()
    await window.api.discardMeeting(active.meetingId)
    await refresh()
    toast('Recording discarded')
  }

  const retry = async (meetingId: number): Promise<void> => {
    setProgress({ meetingId, stage: 'transcribing' })
    await window.api.retryMeetingProcessing(meetingId)
    await refresh()
  }

  const remove = async (meetingId: number): Promise<void> => {
    await window.api.discardMeeting(meetingId)
    await refresh()
    toast('Meeting deleted')
  }

  const processingId = progress && (progress.stage === 'transcribing' || progress.stage === 'extracting') ? progress.meetingId : null

  return (
    <div>
      <div className="card" style={{ marginBottom: 18 }}>
        <h3>Record a meeting</h3>
        {!recording ? (
          <div className="record-panel">
            <input
              type="text"
              style={{ flex: 1 }}
              placeholder="Meeting title (optional)…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <button className="primary" onClick={() => void start()}>
              ● Start recording
            </button>
          </div>
        ) : (
          <div className="record-panel">
            <span className="record-dot" />
            <b>Recording…</b>
            <span className="muted">{formatDuration(elapsed)}</span>
            {recording.micOnly && <span className="pill overdue">mic only</span>}
            <div className="spacer" />
            <button onClick={() => void cancel()}>Discard</button>
            <button className="primary" onClick={() => void stop()}>
              ■ Stop &amp; process
            </button>
          </div>
        )}
        <div className="faint">
          Captures your microphone and the computer&apos;s audio (your Teams call), so both sides of the conversation
          are transcribed. Make sure you have permission to record the meeting.
        </div>
      </div>

      {meetings.length === 0 && <div className="empty">No meetings recorded yet.</div>}

      {meetings.map((meeting) => (
        <div key={meeting.id} className="card meeting-item">
          <div className="row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{meeting.title}</b>
              <div className="faint">
                {formatDateTime(meeting.started_at)}
                {meeting.duration_seconds > 0 && ` · ${formatDuration(meeting.duration_seconds)}`}
              </div>
            </div>
            {processingId === meeting.id ? (
              <span className="pill status-processing">
                {progress?.stage === 'transcribing'
                  ? `transcribing${progress.totalSegments ? ` ${progress.segment}/${progress.totalSegments}` : ''}…`
                  : 'extracting actions…'}
              </span>
            ) : (
              <span className={`pill status-${meeting.status}`}>{meeting.status}</span>
            )}
            {pendingCounts[meeting.id] > 0 && (
              <button
                className="primary"
                onClick={() => openReview({ sourceType: 'meeting', sourceId: meeting.id, title: meeting.title })}
              >
                Review {pendingCounts[meeting.id]} item{pendingCounts[meeting.id] === 1 ? '' : 's'}
              </button>
            )}
            {meeting.status === 'error' && (
              <button onClick={() => void retry(meeting.id)}>Retry</button>
            )}
            {meeting.transcript && (
              <button className="ghost" onClick={() => setExpandedId(expandedId === meeting.id ? null : meeting.id)}>
                {expandedId === meeting.id ? 'Hide transcript' : 'Transcript'}
              </button>
            )}
            <button className="ghost danger" onClick={() => void remove(meeting.id)}>
              ✕
            </button>
          </div>

          {meeting.status === 'error' && meeting.error_message && (
            <div className="faint" style={{ color: 'var(--red)', marginTop: 8 }}>
              {meeting.error_message}
            </div>
          )}

          {meeting.ai_summary && <div className="summary-block">{meeting.ai_summary}</div>}
          {expandedId === meeting.id && meeting.transcript && <div className="transcript">{meeting.transcript}</div>}
        </div>
      ))}
    </div>
  )
}
