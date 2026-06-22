import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { Note } from '../../../shared/types'
import { useStore } from '../store'
import { formatDateTime } from '../dates'

interface Props {
  focusedNoteId?: number | null
  onNoteFocused?: () => void
}

export default function NotepadView({ focusedNoteId = null, onNoteFocused }: Props): React.JSX.Element {
  const { tasks, toast } = useStore()
  const [notes, setNotes] = useState<Note[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [taskId, setTaskId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [fontColor, setFontColor] = useState('#1f2937')
  const [hasUndo, setHasUndo] = useState(false)
  const [hasRedo, setHasRedo] = useState(false)
  const [imageSelected, setImageSelected] = useState(false)
  const editorRef = useRef<HTMLDivElement | null>(null)
  const imagePickerRef = useRef<HTMLInputElement | null>(null)
  const selectedImageRef = useRef<HTMLImageElement | null>(null)
  const historyPastRef = useRef<string[]>([])
  const historyFutureRef = useRef<string[]>([])
  const isApplyingHistoryRef = useRef(false)
  const resizeStateRef = useRef<{
    image: HTMLImageElement
    corner: 'nw' | 'ne' | 'sw' | 'se'
    startX: number
    startWidth: number
  } | null>(null)

  const selected = useMemo(() => notes.find((n) => n.id === selectedId) ?? null, [notes, selectedId])

  const refresh = async (): Promise<void> => {
    const all = await window.api.getNotes()
    setNotes(all)
    if (!selectedId && all[0]) setSelectedId(all[0].id)
  }

  useEffect(() => {
    void refresh()
  }, [])

  useEffect(() => {
    if (!selected) return
    setTitle(selected.title)
    setContent(selected.content)
    setTaskId(selected.task_id ?? null)
  }, [selected?.id, selected])

  useEffect(() => {
    if (!editorRef.current) return
    const nextHtml = selected?.content ?? ''
    if (editorRef.current.innerHTML !== nextHtml) editorRef.current.innerHTML = nextHtml
    historyPastRef.current = [nextHtml]
    historyFutureRef.current = []
    selectedImageRef.current = null
    setImageSelected(false)
    setHasUndo(false)
    setHasRedo(false)
  }, [selected?.id])

  const recordHistory = (html: string): void => {
    const past = historyPastRef.current
    if (past[past.length - 1] === html) return
    past.push(html)
    if (past.length > 120) past.splice(0, past.length - 120)
    historyFutureRef.current = []
    setHasUndo(past.length > 1)
    setHasRedo(false)
  }

  const applyEditorHtml = (html: string): void => {
    if (!editorRef.current) return
    isApplyingHistoryRef.current = true
    editorRef.current.innerHTML = html
    setContent(html)
    window.setTimeout(() => {
      isApplyingHistoryRef.current = false
    }, 0)
  }

  const runUndo = (): void => {
    const past = historyPastRef.current
    if (past.length <= 1) return
    const current = past.pop() ?? ''
    historyFutureRef.current.push(current)
    const previous = past[past.length - 1] ?? ''
    applyEditorHtml(previous)
    setHasUndo(past.length > 1)
    setHasRedo(historyFutureRef.current.length > 0)
  }

  const runRedo = (): void => {
    const future = historyFutureRef.current
    if (future.length === 0) return
    const next = future.pop() ?? ''
    historyPastRef.current.push(next)
    applyEditorHtml(next)
    setHasUndo(historyPastRef.current.length > 1)
    setHasRedo(future.length > 0)
  }

  useEffect(() => {
    if (!focusedNoteId) return
    setSelectedId(focusedNoteId)
    onNoteFocused?.()
  }, [focusedNoteId, onNoteFocused])

  const createNote = async (): Promise<void> => {
    const note = await window.api.createNote({ title: 'New note', content: '', task_id: null })
    await refresh()
    setSelectedId(note.id)
    toast('Note created')
  }

  const save = async (): Promise<void> => {
    if (!selected) return
    setSaving(true)
    try {
      await window.api.updateNote(selected.id, {
        title: title.trim() || 'Untitled note',
        content,
        task_id: taskId
      })
      await refresh()
      toast('Note saved')
    } finally {
      setSaving(false)
    }
  }

  const exec = (command: string, value?: string): void => {
    editorRef.current?.focus()
    document.execCommand(command, false, value)
    const html = editorRef.current?.innerHTML ?? ''
    setContent(html)
    recordHistory(html)
  }

  const insertImageFromFile = async (file: File): Promise<void> => {
    const reader = new FileReader()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result ?? ''))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
    exec('insertImage', dataUrl)
  }

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>): void => {
    const items = Array.from(e.clipboardData.items ?? [])
    const imageItem = items.find((item) => item.type.startsWith('image/'))
    if (!imageItem) return
    const file = imageItem.getAsFile()
    if (!file) return
    e.preventDefault()
    void insertImageFromFile(file).catch(() => toast('Could not paste screenshot', 'error'))
  }

  const tuneImage = (action: 'smaller' | 'larger' | 'left' | 'center' | 'right'): void => {
    const image = selectedImageRef.current
    if (!image) return
    const currentWidth = image.clientWidth || image.naturalWidth || 320
    if (action === 'smaller') image.style.width = `${Math.max(80, Math.round(currentWidth * 0.85))}px`
    if (action === 'larger') image.style.width = `${Math.min(2000, Math.round(currentWidth * 1.15))}px`
    if (action === 'left') {
      image.style.display = 'block'
      image.style.marginLeft = '0'
      image.style.marginRight = 'auto'
    }
    if (action === 'center') {
      image.style.display = 'block'
      image.style.marginLeft = 'auto'
      image.style.marginRight = 'auto'
    }
    if (action === 'right') {
      image.style.display = 'block'
      image.style.marginLeft = 'auto'
      image.style.marginRight = '0'
    }
    const html = editorRef.current?.innerHTML ?? ''
    setContent(html)
    recordHistory(html)
  }

  const detectCorner = (
    image: HTMLImageElement,
    clientX: number,
    clientY: number
  ): 'nw' | 'ne' | 'sw' | 'se' | null => {
    const rect = image.getBoundingClientRect()
    const edge = 16
    const left = clientX <= rect.left + edge
    const right = clientX >= rect.right - edge
    const top = clientY <= rect.top + edge
    const bottom = clientY >= rect.bottom - edge
    if (left && top) return 'nw'
    if (right && top) return 'ne'
    if (left && bottom) return 'sw'
    if (right && bottom) return 'se'
    return null
  }

  useEffect(() => {
    const onMouseMove = (e: MouseEvent): void => {
      const resize = resizeStateRef.current
      if (!resize) return
      const sign = resize.corner === 'nw' || resize.corner === 'sw' ? -1 : 1
      const nextWidth = Math.max(80, Math.round(resize.startWidth + sign * (e.clientX - resize.startX)))
      resize.image.style.width = `${nextWidth}px`
      resize.image.style.height = 'auto'
    }

    const onMouseUp = (): void => {
      const resize = resizeStateRef.current
      if (!resize) return
      resizeStateRef.current = null
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      const html = editorRef.current?.innerHTML ?? ''
      setContent(html)
      recordHistory(html)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [])

  const plainTextFromHtml = (value: string): string =>
    value
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/p>/gi, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()

  const remove = async (): Promise<void> => {
    if (!selected) return
    await window.api.deleteNote(selected.id)
    setSelectedId(null)
    await refresh()
    toast('Note deleted')
  }

  return (
    <div className="notes-layout">
      <div className="notes-list card">
        <div className="row" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0, flex: 1 }}>Notepad</h3>
          <button className="primary" onClick={() => void createNote()}>
            New
          </button>
        </div>
        {notes.length === 0 && <div className="empty">No notes yet. Create one to get started.</div>}
        {notes.map((note) => {
          const task = tasks.find((t) => t.id === note.task_id)
          return (
            <button key={note.id} className={`note-item ${selectedId === note.id ? 'active' : ''}`} onClick={() => setSelectedId(note.id)}>
              <div className="note-title">{note.title || 'Untitled note'}</div>
              <div className="faint">{formatDateTime(note.updated_at)}</div>
              <div className="faint">{plainTextFromHtml(note.content).slice(0, 90) || 'No content yet'}</div>
              {task && <div className="faint">Linked: {task.title}</div>}
            </button>
          )
        })}
      </div>

      <div className="notes-editor card">
        {!selected && <div className="empty">Select a note or create a new one.</div>}
        {selected && (
          <>
            <div className="row">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Note title"
                style={{ flex: 1 }}
              />
              <select value={taskId ?? ''} onChange={(e) => setTaskId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Not linked to task</option>
                {tasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}
                  </option>
                ))}
              </select>
              <button className="primary" disabled={saving} onClick={() => void save()}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button className="ghost danger" onClick={() => void remove()}>
                Delete
              </button>
            </div>
            <div className="note-toolbar">
              <button className="ghost" disabled={!hasUndo} onClick={() => runUndo()}>Undo</button>
              <button className="ghost" disabled={!hasRedo} onClick={() => runRedo()}>Redo</button>
              <button className="ghost" onClick={() => exec('bold')}>Bold</button>
              <button className="ghost" onClick={() => exec('italic')}>Italic</button>
              <button className="ghost" onClick={() => exec('underline')}>Underline</button>
              <button className="ghost" onClick={() => exec('insertUnorderedList')}>Bullets</button>
              <button className="ghost" onClick={() => exec('insertOrderedList')}>Numbered</button>
              <button className="ghost" onClick={() => exec('formatBlock', 'h2')}>H2</button>
              <button className="ghost" onClick={() => exec('formatBlock', 'blockquote')}>Quote</button>
              <button
                className="ghost"
                onClick={() => {
                  const url = window.prompt('Insert link URL')
                  if (url) exec('createLink', url)
                }}
              >
                Link
              </button>
              <button className="ghost" onClick={() => exec('removeFormat')}>Clear</button>
              <label className="note-color">
                Text color
                <input
                  type="color"
                  value={fontColor}
                  onChange={(e) => {
                    setFontColor(e.target.value)
                    exec('foreColor', e.target.value)
                  }}
                />
              </label>
              <button className="ghost" onClick={() => imagePickerRef.current?.click()}>
                Add image
              </button>
              {imageSelected && (
                <>
                  <button className="ghost" onClick={() => tuneImage('smaller')}>Image -</button>
                  <button className="ghost" onClick={() => tuneImage('larger')}>Image +</button>
                  <button className="ghost" onClick={() => tuneImage('left')}>Left</button>
                  <button className="ghost" onClick={() => tuneImage('center')}>Center</button>
                  <button className="ghost" onClick={() => tuneImage('right')}>Right</button>
                </>
              )}
              <input
                ref={imagePickerRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void insertImageFromFile(file).catch(() => toast('Could not add image', 'error'))
                  e.currentTarget.value = ''
                }}
              />
            </div>
            <div
              ref={editorRef}
              className="note-rich-editor"
              contentEditable
              suppressContentEditableWarning
              onInput={(e) => {
                const html = (e.currentTarget as HTMLDivElement).innerHTML
                setContent(html)
                if (!isApplyingHistoryRef.current) recordHistory(html)
              }}
              onClick={(e) => {
                const target = e.target as HTMLElement
                if (target.tagName === 'IMG') {
                  const img = target as HTMLImageElement
                  selectedImageRef.current?.classList.remove('note-image-selected')
                  selectedImageRef.current = img
                  img.classList.add('note-image-selected')
                  setImageSelected(true)
                  return
                }
                selectedImageRef.current?.classList.remove('note-image-selected')
                selectedImageRef.current = null
                setImageSelected(false)
              }}
              onMouseDown={(e) => {
                const target = e.target as HTMLElement
                if (target.tagName !== 'IMG') return
                const img = target as HTMLImageElement
                const corner = detectCorner(img, e.clientX, e.clientY)
                if (!corner) return
                e.preventDefault()
                e.stopPropagation()
                const computedWidth = img.clientWidth || img.naturalWidth || 240
                resizeStateRef.current = {
                  image: img,
                  corner,
                  startX: e.clientX,
                  startWidth: computedWidth
                }
                document.body.style.userSelect = 'none'
                document.body.style.cursor = corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize'
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                  e.preventDefault()
                  if (e.shiftKey) runRedo()
                  else runUndo()
                }
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                  e.preventDefault()
                  runRedo()
                }
              }}
              onPaste={handleEditorPaste}
            />
            <div className="faint">Tip: paste screenshots with Ctrl+V. Click and drag an image corner to resize.</div>
          </>
        )}
      </div>
    </div>
  )
}
