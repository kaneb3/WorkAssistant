import React, { useEffect, useState } from 'react'
import { StoreProvider, useStore } from './store'
import DashboardView from './views/DashboardView'
import TimelineView from './views/TimelineView'
import ListsView from './views/ListsView'
import EmailsView from './views/EmailsView'
import SearchView from './views/SearchView'
import NotepadView from './views/NotepadView'
import { IconHome, IconTimeline, IconList, IconMail, IconSearch, IconNote } from './icons'

type View = 'dashboard' | 'timeline' | 'lists' | 'emails' | 'notepad' | 'search'

const NAV: { id: View; label: string; icon: () => React.JSX.Element }[] = [
  { id: 'dashboard', label: 'Overview', icon: IconHome },
  { id: 'timeline', label: 'Timeline', icon: IconTimeline },
  { id: 'lists', label: 'Tasks', icon: IconList },
  { id: 'emails', label: 'Mail', icon: IconMail },
  { id: 'notepad', label: 'Notepad', icon: IconNote },
  { id: 'search', label: 'Search', icon: IconSearch }
]

const TITLES: Record<View, string> = {
  dashboard: 'Overview',
  timeline: 'Timeline',
  lists: 'Tasks',
  emails: 'Mail',
  notepad: 'Notepad',
  search: 'Search'
}

function Shell(): React.JSX.Element {
  const { toastState } = useStore()
  const [view, setView] = useState<View>('dashboard')
  const [query, setQuery] = useState('')
  const [focusedEmailId, setFocusedEmailId] = useState<number | null>(null)
  const [focusedNoteId, setFocusedNoteId] = useState<number | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  useEffect(() => {
    const onOpenEmail = (event: Event): void => {
      const custom = event as CustomEvent<{ emailId?: number }>
      if (!custom.detail?.emailId) return
      setFocusedEmailId(custom.detail.emailId)
      setView('emails')
    }
    window.addEventListener('work-assistant:open-email', onOpenEmail as EventListener)
    return () => window.removeEventListener('work-assistant:open-email', onOpenEmail as EventListener)
  }, [])

  useEffect(() => {
    const onOpenNote = (event: Event): void => {
      const custom = event as CustomEvent<{ noteId?: number }>
      if (!custom.detail?.noteId) return
      setFocusedNoteId(custom.detail.noteId)
      setView('notepad')
    }
    window.addEventListener('work-assistant:open-note', onOpenNote as EventListener)
    return () => window.removeEventListener('work-assistant:open-note', onOpenNote as EventListener)
  }, [])

  const submitSearch = (e: React.FormEvent): void => {
    e.preventDefault()
    if (query.trim()) setView('search')
  }

  return (
    <div className="app">
      <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="brand">
          <span className="brand-mark" />
          <span className="brand-text">Work Assistant</span>
          <button className="sidebar-toggle" onClick={() => setSidebarCollapsed((value) => !value)}>
            {sidebarCollapsed ? '›' : '‹'}
          </button>
        </div>
        <nav className="nav">
          {NAV.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                className={`nav-btn ${view === item.id ? 'active' : ''}`}
                onClick={() => setView(item.id)}
              >
                <Icon />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>
      </aside>

      <div className="main">
      <header className="topbar">
        <h1>{TITLES[view]}</h1>
        <form onSubmit={submitSearch}>
          <input
            className="search"
            type="text"
            placeholder="Search tasks and emails"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </form>
      </header>

      <main className="content">
        <div className="view" key={view}>
          {view === 'dashboard' && <DashboardView />}
          {view === 'timeline' && <TimelineView />}
          {view === 'lists' && <ListsView />}
          {view === 'emails' && <EmailsView focusedEmailId={focusedEmailId} onEmailFocused={() => setFocusedEmailId(null)} />}
          {view === 'notepad' && <NotepadView focusedNoteId={focusedNoteId} onNoteFocused={() => setFocusedNoteId(null)} />}
          {view === 'search' && <SearchView query={query} />}
        </div>
      </main>
      </div>

      {toastState && <div className={`toast ${toastState.kind}`}>{toastState.message}</div>}
    </div>
  )
}

export default function App(): React.JSX.Element {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}
