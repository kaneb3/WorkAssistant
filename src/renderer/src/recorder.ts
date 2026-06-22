import type { AudioFormat } from '../../shared/types'

const SEGMENT_MS = 10 * 60 * 1000 // rotate segments every 10 minutes
const WAV_SAMPLE_RATE = 16000 // whisper.cpp's native rate

export interface RecorderHandles {
  micOnly: boolean
}

/**
 * Records mic + system loopback audio mixed to mono.
 * - 'webm' (opus): compact, used for OpenAI Whisper API uploads
 * - 'wav' (16 kHz 16-bit PCM): larger, consumed directly by local whisper.cpp
 */
export class MeetingRecorder {
  private meetingId: number
  private format: AudioFormat
  private audioCtx: AudioContext | null = null
  private mixedStream: MediaStream | null = null
  private sourceStreams: MediaStream[] = []
  private segmentIndex = 0
  private uploads: Promise<void>[] = []
  private rotateTimer: number | null = null
  private startedAt = 0

  // webm mode
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []

  // wav mode
  private processor: ScriptProcessorNode | null = null
  private wavBuffers: Float32Array[] = []

  constructor(meetingId: number, format: AudioFormat) {
    this.meetingId = meetingId
    this.format = format
  }

  async start(): Promise<RecorderHandles> {
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true }
    })
    this.sourceStreams.push(mic)

    // System (loopback) audio - granted by the main process display-media handler.
    let system: MediaStream | null = null
    try {
      system = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
      for (const track of system.getVideoTracks()) {
        track.stop()
        system.removeTrack(track)
      }
      if (system.getAudioTracks().length === 0) system = null
      else this.sourceStreams.push(system)
    } catch {
      system = null
    }

    this.audioCtx = new AudioContext(this.format === 'wav' ? { sampleRate: WAV_SAMPLE_RATE } : undefined)
    const micSource = this.audioCtx.createMediaStreamSource(mic)
    const systemSource = system ? this.audioCtx.createMediaStreamSource(system) : null

    if (this.format === 'wav') {
      // Mono ScriptProcessor: the input is automatically downmixed to one channel
      this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1)
      micSource.connect(this.processor)
      systemSource?.connect(this.processor)
      this.processor.onaudioprocess = (e): void => {
        this.wavBuffers.push(new Float32Array(e.inputBuffer.getChannelData(0)))
      }
      // Processor only runs while connected to the destination; keep it silent
      const mute = this.audioCtx.createGain()
      mute.gain.value = 0
      this.processor.connect(mute)
      mute.connect(this.audioCtx.destination)
    } else {
      const dest = this.audioCtx.createMediaStreamDestination()
      micSource.connect(dest)
      systemSource?.connect(dest)
      this.mixedStream = dest.stream
      this.startWebmSegment()
    }

    this.startedAt = Date.now()
    this.rotateTimer = window.setInterval(() => this.rotateSegment(), SEGMENT_MS)

    return { micOnly: system === null }
  }

  get elapsedSeconds(): number {
    return this.startedAt ? (Date.now() - this.startedAt) / 1000 : 0
  }

  // ---------- webm ----------

  private startWebmSegment(): void {
    if (!this.mixedStream) return
    this.chunks = []
    const recorder = new MediaRecorder(this.mixedStream, {
      mimeType: 'audio/webm;codecs=opus',
      audioBitsPerSecond: 64000
    })
    const index = this.segmentIndex
    recorder.ondataavailable = (e): void => {
      if (e.data.size > 0) this.chunks.push(e.data)
    }
    recorder.onstop = (): void => {
      const blob = new Blob(this.chunks, { type: 'audio/webm' })
      if (blob.size > 0) {
        const upload = blob
          .arrayBuffer()
          .then((buf) => window.api.appendMeetingChunk(this.meetingId, index, buf, 'webm'))
        this.uploads.push(upload)
      }
    }
    recorder.start(1000)
    this.recorder = recorder
  }

  // ---------- wav ----------

  private flushWavSegment(): void {
    const buffers = this.wavBuffers
    this.wavBuffers = []
    if (buffers.length === 0) return
    const index = this.segmentIndex
    const wav = encodeWav(buffers, this.audioCtx?.sampleRate ?? WAV_SAMPLE_RATE)
    this.uploads.push(window.api.appendMeetingChunk(this.meetingId, index, wav, 'wav'))
  }

  // ---------- shared ----------

  private rotateSegment(): void {
    if (this.format === 'wav') {
      this.flushWavSegment()
      this.segmentIndex += 1
    } else {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.recorder.stop()
      }
      this.segmentIndex += 1
      this.startWebmSegment()
    }
  }

  async stop(): Promise<number> {
    if (this.rotateTimer !== null) {
      window.clearInterval(this.rotateTimer)
      this.rotateTimer = null
    }
    const duration = this.elapsedSeconds

    if (this.format === 'wav') {
      this.processor?.disconnect()
      this.processor = null
      this.flushWavSegment()
    } else if (this.recorder && this.recorder.state !== 'inactive') {
      const recorder = this.recorder
      await new Promise<void>((resolve) => {
        const prevOnStop = recorder.onstop?.bind(recorder)
        recorder.onstop = (e): void => {
          prevOnStop?.(e as Event)
          resolve()
        }
        recorder.stop()
      })
    }

    await Promise.all(this.uploads)

    for (const stream of this.sourceStreams) {
      for (const track of stream.getTracks()) track.stop()
    }
    if (this.audioCtx) await this.audioCtx.close()
    return duration
  }
}

/** Encode Float32 sample buffers as a 16-bit PCM mono WAV file */
function encodeWav(buffers: Float32Array[], sampleRate: number): ArrayBuffer {
  const totalSamples = buffers.reduce((sum, b) => sum + b.length, 0)
  const dataSize = totalSamples * 2
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  const writeString = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeString(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (const samples of buffers) {
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]))
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      offset += 2
    }
  }
  return buffer
}
