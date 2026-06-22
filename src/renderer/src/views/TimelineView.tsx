import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { addDays, todayISO } from '../dates'
import type { Task } from '../../../shared/types'

const DAYS_BEFORE = 21
const DAYS_AFTER = 90
const DAY_WIDTH = 170

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]
type TimelineMode = 'timeline' | 'workweek'
const WORK_START_HOUR = 7
const WORK_END_HOUR = 19
const PIXELS_PER_MINUTE = 1.1

function mondayOf(iso: string): string {
  const date = new Date(iso + 'T00:00:00')
  const day = date.getDay()
  const offset = day === 0 ? -6 : 1 - day
  return addDays(iso, offset)
}

function formatWeekRange(startIso: string): string {
  const endIso = addDays(startIso, 4)
  const start = new Date(startIso + 'T00:00:00')
  const end = new Date(endIso + 'T00:00:00')
  const startLabel = `${MONTHS[start.getMonth()].slice(0, 3)} ${start.getDate()}`
  const endLabel = `${MONTHS[end.getMonth()].slice(0, 3)} ${end.getDate()}`
  return `${startLabel} - ${endLabel}`
}

function shiftIsoToDate(isoDateTime: string, targetDateIso: string): string {
  const src = new Date(isoDateTime)
  const target = new Date(targetDateIso + 'T00:00:00')
  src.setFullYear(target.getFullYear(), target.getMonth(), target.getDate())
  return src.toISOString()
}

function timeText(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function TimelineView(): React.JSX.Element {
  const { tasks, lists, refreshTasks, toast } = useStore()
  const [mode, setMode] = useState<TimelineMode>('timeline')
  const [dragOverDay, setDragOverDay] = useState<string | null>(null)
  const [trayOver, setTrayOver] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [visibleMonth, setVisibleMonth] = useState('')
  const [workWeekStart, setWorkWeekStart] = useState(mondayOf(todayISO()))
  const trackRef = useRef<HTMLDivElement>(null)
  const panState = useRef<{ startX: number; startScroll: number } | null>(null)
  const [panning, setPanning] = useState(false)
  const [nowTick, setNowTick] = useState(Date.now())

  const today = todayISO()
  const now = new Date(nowTick)
  const days = useMemo(() => {
    const result: string[] = []
    for (let i = -DAYS_BEFORE; i <= DAYS_AFTER; i++) result.push(addDays(today, i))
    return result
  }, [today])

  const visible = tasks.filter((t) => (showDone ? true : t.status === 'open') && t.parent_task_id === null)
  const unscheduled = visible.filter((t) => !t.due_date)
  const workWeekDays = useMemo(() => Array.from({ length: 5 }, (_, i) => addDays(workWeekStart, i)), [workWeekStart])
  const workWeekSet = useMemo(() => new Set(workWeekDays), [workWeekDays])
  const weekendInWeek = useMemo(() => [addDays(workWeekStart, 5), addDays(workWeekStart, 6)], [workWeekStart])
  const weekendTasks = visible.filter((t) => !!t.due_date && weekendInWeek.includes(t.due_date))
  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const t of visible) {
      if (!t.due_date) continue
      const arr = map.get(t.due_date) ?? []
      arr.push(t)
      map.set(t.due_date, arr)
    }
    return map
  }, [visible])

  const scrollToDay = (iso: string, smooth = true): void => {
    const track = trackRef.current
    if (!track) return
    const idx = days.indexOf(iso)
    if (idx === -1) return
    track.scrollTo({
      left: idx * DAY_WIDTH - track.clientWidth / 2 + DAY_WIDTH / 2,
      behavior: smooth ? 'smooth' : 'auto'
    })
  }

  useEffect(() => {
    scrollToDay(today, false)
    updateVisibleMonth()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const updateVisibleMonth = (): void => {
    const track = trackRef.current
    if (!track) return
    const idx = Math.min(
      days.length - 1,
      Math.max(0, Math.round((track.scrollLeft + track.clientWidth / 2) / DAY_WIDTH))
    )
    const d = new Date(days[idx] + 'T00:00:00')
    setVisibleMonth(`${MONTHS[d.getMonth()]} ${d.getFullYear()}`)
  }

  // --- Pan by dragging the track background ---
  const onPointerDown = (e: React.PointerEvent): void => {
    // Don't hijack drags that start on a task card
    if ((e.target as HTMLElement).closest('.tl-card')) return
    const track = trackRef.current
    if (!track) return
    panState.current = { startX: e.clientX, startScroll: track.scrollLeft }
    setPanning(true)
    track.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent): void => {
    const track = trackRef.current
    if (!track || !panState.current) return
    track.scrollLeft = panState.current.startScroll - (e.clientX - panState.current.startX)
  }
  const endPan = (): void => {
    panState.current = null
    setPanning(false)
  }

  // Vertical wheel scrolls the timeline horizontally
  const onWheel = (e: React.WheelEvent): void => {
    const track = trackRef.current
    if (!track) return
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      track.scrollLeft += e.deltaY
    }
  }

  const shiftDays = (count: number): void => {
    const track = trackRef.current
    if (!track) return
    track.scrollBy({ left: count * DAY_WIDTH, behavior: 'smooth' })
  }

  const shiftWeek = (count: number): void => {
    setWorkWeekStart((current) => addDays(current, count * 7))
  }

  const importMeetings = async (): Promise<void> => {
    const result = await window.api.importMeetingsFromOutlook()
    await refreshTasks()
    if (result.imported > 0) toast(`Imported ${result.imported} meeting${result.imported === 1 ? '' : 's'} from Outlook`)
    for (const err of result.errors) toast(err, 'error')
  }

  const dropOnDay = async (iso: string | null, e: React.DragEvent): Promise<void> => {
    e.preventDefault()
    setDragOverDay(null)
    setTrayOver(false)
    const id = Number(e.dataTransfer.getData('text/task-id'))
    if (!id) return
    const task = tasks.find((item) => item.id === id)
    if (!task) return
    if (!iso) {
      await window.api.updateTask(id, { due_date: null, start_at: null, end_at: null })
      await refreshTasks()
      return
    }
    let startAt = task.start_at
    let endAt = task.end_at
    if (startAt) startAt = shiftIsoToDate(startAt, iso)
    if (endAt) endAt = shiftIsoToDate(endAt, iso)
    await window.api.updateTask(id, { due_date: iso, start_at: startAt, end_at: endAt })
    await refreshTasks()
  }

  const hourLabels = useMemo(
    () => Array.from({ length: WORK_END_HOUR - WORK_START_HOUR + 1 }, (_, i) => WORK_START_HOUR + i),
    []
  )

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div className="tl-wrap">
      <div className="tl-controls">
        <div className="tl-mode-toggle">
          <button className={mode === 'timeline' ? 'primary' : 'ghost'} onClick={() => setMode('timeline')}>
            Timeline
          </button>
          <button className={mode === 'workweek' ? 'primary' : 'ghost'} onClick={() => setMode('workweek')}>
            Mon-Fri Calendar
          </button>
        </div>
        {mode === 'timeline' ? (
          <>
            <button className="primary" onClick={() => scrollToDay(today)}>
              Today
            </button>
            <button className="ghost" onClick={() => shiftDays(-7)}>
              ‹ Week
            </button>
            <button className="ghost" onClick={() => shiftDays(7)}>
              Week ›
            </button>
            <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', marginLeft: 8 }}>{visibleMonth}</span>
          </>
        ) : (
          <>
            <button className="primary" onClick={() => setWorkWeekStart(mondayOf(today))}>
              This week
            </button>
            <button className="ghost" onClick={() => shiftWeek(-1)}>
              ‹ Week
            </button>
            <button className="ghost" onClick={() => shiftWeek(1)}>
              Week ›
            </button>
            <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: '-0.01em', marginLeft: 8 }}>
              {formatWeekRange(workWeekStart)}
            </span>
          </>
        )}
        <div className="spacer" />
        <button className="ghost" onClick={() => void importMeetings()}>
          Import Outlook meetings
        </button>
        <label className="row faint" style={{ gap: 6 }}>
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          Completed
        </label>
      </div>

      {mode === 'timeline' ? (
        <div className="tl-track-outer">
          <div
            ref={trackRef}
            className={`tl-track ${panning ? 'panning' : ''}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPan}
            onPointerCancel={endPan}
            onWheel={onWheel}
            onScroll={updateVisibleMonth}
          >
            {days.map((iso) => {
              const d = new Date(iso + 'T00:00:00')
              const dow = d.getDay()
              const isToday = iso === today
              const isFirst = d.getDate() === 1
              const dayTasks = byDay.get(iso) ?? []
              return (
                <div
                  key={iso}
                  className={`tl-day ${dow === 0 || dow === 6 ? 'weekend' : ''} ${isToday ? 'today' : ''} ${
                    dragOverDay === iso ? 'drag-over' : ''
                  }`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDragOverDay(iso)
                  }}
                  onDragLeave={() => setDragOverDay((cur) => (cur === iso ? null : cur))}
                  onDrop={(e) => void dropOnDay(iso, e)}
                >
                  <div className="tl-day-head">
                    <div className="dow">{DOW[dow]}</div>
                    <div className="num">{d.getDate()}</div>
                    {(isFirst || isToday) && <div className="month">{MONTHS[d.getMonth()].slice(0, 3)}</div>}
                  </div>
                  <div className="tl-day-body">
                    {dayTasks.map((task) => (
                      <TimelineCard
                        key={task.id}
                        task={task}
                        listColor={lists.find((l) => l.id === task.list_id)?.color}
                        overdue={iso < today && task.status === 'open'}
                      />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="tl-track-outer">
          <div className="cw-time-layout">
            <div className="cw-times">
              {hourLabels.map((hour) => (
                <div key={hour} className="cw-time-label">
                  {String(hour).padStart(2, '0')}:00
                </div>
              ))}
            </div>
            <div className="cw-grid">
            {workWeekDays.map((iso) => {
              const d = new Date(iso + 'T00:00:00')
              const dow = d.getDay()
              const dayTasks = (byDay.get(iso) ?? []).filter((task) => workWeekSet.has(task.due_date ?? ''))
              const timedTasks = dayTasks.filter((task) => task.start_at && task.end_at)
              const allDayTasks = dayTasks.filter((task) => !task.start_at || !task.end_at)
              const isToday = iso === today
              return (
                <div
                  key={iso}
                  className={`cw-day ${isToday ? 'today' : ''} ${dragOverDay === iso ? 'drag-over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDragOverDay(iso)
                  }}
                  onDragLeave={() => setDragOverDay((cur) => (cur === iso ? null : cur))}
                  onDrop={(e) => void dropOnDay(iso, e)}
                >
                  <div className="cw-head">
                    <div className="dow">{DOW[dow]}</div>
                    <div className="num">{d.getDate()}</div>
                  </div>
                  <div className="cw-all-day">
                    {allDayTasks.map((task) => (
                      <TimelineCard
                        key={task.id}
                        task={task}
                        listColor={lists.find((l) => l.id === task.list_id)?.color}
                        overdue={iso < today && task.status === 'open'}
                      />
                    ))}
                  </div>
                  <div className="cw-body">
                    <div className="cw-hour-lines">
                      {hourLabels.map((hour) => (
                        <div key={hour} className="cw-hour-line" />
                      ))}
                    </div>
                    {isToday && (
                      <div
                        className="cw-now-line"
                        style={{
                          top:
                            Math.max(
                              0,
                              Math.min(
                                (WORK_END_HOUR - WORK_START_HOUR) * 60,
                                now.getHours() * 60 + now.getMinutes() - WORK_START_HOUR * 60
                              )
                            ) * PIXELS_PER_MINUTE
                        }}
                      >
                        <span>{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    )}
                    {timedTasks.map((task) => {
                      const start = new Date(task.start_at as string)
                      const end = new Date(task.end_at as string)
                      const startMinutes = start.getHours() * 60 + start.getMinutes()
                      const endMinutes = end.getHours() * 60 + end.getMinutes()
                      const minStart = WORK_START_HOUR * 60
                      const minEnd = WORK_END_HOUR * 60
                      const top = Math.max(0, startMinutes - minStart) * PIXELS_PER_MINUTE
                      const height = Math.max(26, (Math.min(endMinutes, minEnd) - Math.max(startMinutes, minStart)) * PIXELS_PER_MINUTE)
                      const isPastMeeting = task.source_type === 'meeting' && end.getTime() < now.getTime()
                      return (
                        <div key={task.id} className={`cw-event ${isPastMeeting ? 'past' : ''}`} style={{ top, height }}>
                          <TimelineCard
                            task={task}
                            listColor={lists.find((l) => l.id === task.list_id)?.color}
                            overdue={iso < today && task.status === 'open'}
                            compact
                            timeLabel={`${timeText(task.start_at)}-${timeText(task.end_at)}`}
                            hideToggle
                          />
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
            </div>
          </div>
        </div>
      )}

      {mode === 'workweek' && (
        <div className="tl-tray">
          <div className="tl-tray-head">
            Weekend tasks this week — {weekendTasks.length} task{weekendTasks.length === 1 ? '' : 's'}
          </div>
          <div className="tl-tray-cards">
            {weekendTasks.length === 0 && <span className="faint">No tasks on Saturday or Sunday.</span>}
            {weekendTasks.map((task) => (
              <TimelineCard key={task.id} task={task} listColor={lists.find((l) => l.id === task.list_id)?.color} />
            ))}
          </div>
        </div>
      )}

      <div
        className={`tl-tray ${trayOver ? 'drag-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setTrayOver(true)
        }}
        onDragLeave={() => setTrayOver(false)}
        onDrop={(e) => void dropOnDay(null, e)}
      >
        <div className="tl-tray-head">
          Unscheduled — {unscheduled.length} task{unscheduled.length === 1 ? '' : 's'} · drop here to remove a date
        </div>
        <div className="tl-tray-cards">
          {unscheduled.length === 0 && <span className="faint">Everything has a date.</span>}
          {unscheduled.map((task) => (
            <TimelineCard key={task.id} task={task} listColor={lists.find((l) => l.id === task.list_id)?.color} />
          ))}
        </div>
      </div>
    </div>
  )
}

function TimelineCard({
  task,
  listColor,
  overdue = false,
  compact = false,
  timeLabel,
  hideToggle = false
}: {
  task: Task
  listColor?: string
  overdue?: boolean
  compact?: boolean
  timeLabel?: string
  hideToggle?: boolean
}): React.JSX.Element {
  const { refreshTasks } = useStore()

  const toggle = async (): Promise<void> => {
    await window.api.updateTask(task.id, { status: task.status === 'done' ? 'open' : 'done' })
    await refreshTasks()
  }

  return (
    <div
      className={`tl-card ${task.status === 'done' ? 'done' : ''} ${compact ? 'compact' : ''}`}
      style={{ borderLeftColor: listColor ?? 'transparent' }}
      draggable
      onDragStart={(e) => {
        e.stopPropagation()
        e.dataTransfer.setData('text/task-id', String(task.id))
      }}
    >
      <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
        {!hideToggle && <input type="checkbox" checked={task.status === 'done'} onChange={() => void toggle()} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="tl-card-title">{task.title}</div>
          {(timeLabel || task.start_at) && (
            <div className="faint">{timeLabel ?? `${timeText(task.start_at)}-${timeText(task.end_at) ?? ''}`}</div>
          )}
          <div className="task-meta">
            {overdue && <span className="pill overdue">overdue</span>}
            {task.priority !== 'none' && <span className={`pill ${task.priority}`}>{task.priority}</span>}
            {task.source_type !== 'manual' && task.source_type !== 'meeting' && (
              <span className="pill source">{task.source_type}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
