import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { AppSettings, List, SourceType, Task } from '../../shared/types'

interface ReviewTarget {
  sourceType: SourceType
  sourceId: number
  title: string
}

interface AppStore {
  lists: List[]
  tasks: Task[]
  settings: AppSettings
  refreshLists: () => Promise<void>
  refreshTasks: () => Promise<void>
  refreshSettings: () => Promise<void>
  reviewTarget: ReviewTarget | null
  openReview: (target: ReviewTarget) => void
  closeReview: () => void
  toast: (message: string, kind?: 'info' | 'error') => void
  toastState: { message: string; kind: 'info' | 'error' } | null
}

const Ctx = createContext<AppStore | null>(null)

export function useStore(): AppStore {
  const store = useContext(Ctx)
  if (!store) throw new Error('Store not available')
  return store
}

export function StoreProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [lists, setLists] = useState<List[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [settings, setSettings] = useState<AppSettings>({
    provider: 'openai',
    model: 'gpt-4o-mini',
    hasOpenAIKey: false,
    hasAnthropicKey: false,
    ollamaUrl: 'http://localhost:11434',
    transcription: 'openai',
    whisperExePath: '',
    whisperModelPath: ''
  })
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null)
  const [toastState, setToastState] = useState<{ message: string; kind: 'info' | 'error' } | null>(null)

  const refreshLists = useCallback(async () => setLists(await window.api.getLists()), [])
  const refreshTasks = useCallback(async () => setTasks(await window.api.getTasks()), [])
  const refreshSettings = useCallback(async () => setSettings(await window.api.getSettings()), [])

  useEffect(() => {
    void refreshLists()
    void refreshTasks()
    void refreshSettings()
  }, [refreshLists, refreshTasks, refreshSettings])

  const toast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToastState({ message, kind })
    window.setTimeout(() => setToastState(null), 4000)
  }, [])

  const store = useMemo<AppStore>(
    () => ({
      lists,
      tasks,
      settings,
      refreshLists,
      refreshTasks,
      refreshSettings,
      reviewTarget,
      openReview: setReviewTarget,
      closeReview: () => setReviewTarget(null),
      toast,
      toastState
    }),
    [lists, tasks, settings, refreshLists, refreshTasks, refreshSettings, reviewTarget, toast, toastState]
  )

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}
