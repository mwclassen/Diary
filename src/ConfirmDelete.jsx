import { useEffect, useRef } from 'react'

export default function ConfirmDelete({ entry, busy, onCancel, onConfirm }) {
  const keepRef = useRef(null)

  useEffect(() => {
    keepRef.current?.focus()
    const onKey = (event) => {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onCancel])

  const preview = entry.body?.trim()
    ? entry.body.trim().slice(0, 180)
    : 'This note is a photo.'

  return (
    <div
      className="confirm-layer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-title"
      onClick={() => { if (!busy) onCancel() }}
    >
      <div className="confirm-card" onClick={(event) => event.stopPropagation()}>
        <h2 id="delete-title">Delete this note?</h2>
        <p className="preview">{preview}</p>
        <p className="help">It will be gone for both of you.</p>
        <div className="tools">
          <button ref={keepRef} type="button" className="ghost" onClick={onCancel} disabled={busy}>Keep</button>
          <span className="spacer" />
          <button type="button" className="primary danger-fill" onClick={onConfirm} disabled={busy}>
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}
