import React, { useEffect, useState } from 'react'
import type { ExtractedItem, Priority } from '../../../shared/types'
import { useStore } from '../store'

interface Draft {
  item: ExtractedItem
  checked: boolean
  title: string
  notes: string
  due_date: string
  priority: Priority
  list_id: number
}

export default function ReviewModal(): React.JSX.Element | null {
  const { reviewTarget, closeReview, lists, refreshTasks, toast } = useStore()
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!reviewTarget) return
    setLoading(true)
    void window.api.getPendingExtracted(reviewTarget.sourceType, reviewTarget.sourceId).then((items) => {
      const defaultList = lists[0]?.id ?? 1
      setDrafts(
        items.map((item) => ({
          item,
          checked: true,
          title: item.title,
          notes: [item.details, item.owner && item.owner.toLowerCase() !== 'me' ? `Owner: ${item.owner}` : '']
            .filter(Boolean)
            .join('\n'),
          due_date: item.suggested_due_date ?? '',
          priority: 'none',
          list_id: defaultList
        }))
      )
      setLoading(false)
    })
  }, [reviewTarget, lists])

  if (!reviewTarget) return null

  const update = (idx: number, patch: Partial<Draft>): void => {
    setDrafts((prev) => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)))
  }

  const dismiss = async (idx: number): Promise<void> => {
    const draft = drafts[idx]
    await window.api.dismissExtracted(draft.item.id)
    setDrafts((prev) => prev.filter((_, i) => i !== idx))
  }

  const accept = async (): Promise<void> => {
    const selected = drafts.filter((d) => d.checked && d.title.trim())
    if (selected.length === 0) {
      closeReview()
      return
    }
    setSaving(true)
    try {
      await window.api.acceptExtracted(
        selected.map((d) => ({
          extracted_id: d.item.id,
          list_id: d.list_id,
          title: d.title.trim(),
          notes: d.notes,
          due_date: d.due_date || null,
          priority: d.priority
        }))
      )
      await refreshTasks()
      toast(`Added ${selected.length} task${selected.length === 1 ? '' : 's'}`)
      closeReview()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={closeReview}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Review suggested action items</h2>
        <div className="faint">{reviewTarget.title}</div>

        {loading && <div className="empty">Loading…</div>}
        {!loading && drafts.length === 0 && <div className="empty">Nothing pending to review for this item.</div>}

        {drafts.map((draft, idx) => (
          <div key={draft.item.id} className={`review-item ${draft.checked ? '' : 'unchecked'}`}>
            <input
              type="checkbox"
              checked={draft.checked}
              onChange={(e) => update(idx, { checked: e.target.checked })}
            />
            <div className="review-fields">
              <input type="text" value={draft.title} onChange={(e) => update(idx, { title: e.target.value })} />
              {draft.notes && (
                <textarea rows={2} value={draft.notes} onChange={(e) => update(idx, { notes: e.target.value })} />
              )}
              <div className="grid">
                <input
                  type="date"
                  value={draft.due_date}
                  onChange={(e) => update(idx, { due_date: e.target.value })}
                />
                <select
                  value={draft.priority}
                  onChange={(e) => update(idx, { priority: e.target.value as Priority })}
                >
                  <option value="none">No priority</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
                <select value={draft.list_id} onChange={(e) => update(idx, { list_id: Number(e.target.value) })}>
                  {lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="row">
                <button className="ghost danger" onClick={() => void dismiss(idx)}>
                  Dismiss suggestion
                </button>
              </div>
            </div>
          </div>
        ))}

        <div className="row" style={{ marginTop: 16 }}>
          <div className="spacer" />
          <button onClick={closeReview}>Cancel</button>
          <button className="primary" disabled={saving || loading} onClick={() => void accept()}>
            {saving ? 'Adding…' : 'Add selected to my tasks'}
          </button>
        </div>
      </div>
    </div>
  )
}
