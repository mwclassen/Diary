import { useEffect, useState } from 'react'
import ConfirmDelete from './ConfirmDelete.jsx'
import { dayBounds, formatDay, formatTime, fromLocalParts, monthBounds, monthWeeks, todayKey } from './dates.js'
import { IconBack } from './icons.jsx'

const WEEKDAYS = Array.from({ length: 7 }, (_, index) => (
  new Intl.DateTimeFormat(undefined, { weekday: 'narrow' }).format(new Date(2026, 0, 4 + index))
))

function monthTitle(year, month) {
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, month, 1))
}

function marksFor(marks, myId) {
  const map = new Map()
  for (const mark of marks) {
    const key = todayKey(new Date(mark.at))
    const current = map.get(key) || { you: false, them: false }
    if (mark.authorId === myId) current.you = true
    else current.them = true
    map.set(key, current)
  }
  return map
}

export default function Calendar({ api, me, initialDate, onBack, onCompose, onReply, onDelete, onToast }) {
  const start = /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? fromLocalParts(initialDate, '12:00') : new Date()
  const [month, setMonth] = useState({ year: start.getFullYear(), month: start.getMonth() })
  const [selected, setSelected] = useState(() => (/^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : todayKey()))
  const [marks, setMarks] = useState([])
  const [notes, setNotes] = useState([])
  const [loadingDay, setLoadingDay] = useState(true)
  const [lightbox, setLightbox] = useState(null)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const today = todayKey()
  const now = new Date()
  const currentMonth = now.getFullYear() === month.year && now.getMonth() === month.month
  const byDay = marksFor(marks, me.user.id)
  const weeks = monthWeeks(month.year, month.month)

  useEffect(() => {
    let cancel = false
    const bounds = monthBounds(month.year, month.month)
    api.days(bounds.from, bounds.to)
      .then((data) => { if (!cancel) setMarks(data.marks || []) })
      .catch((err) => { if (!cancel) onToast(err.message) })
    return () => { cancel = true }
  }, [api, month.year, month.month, onToast])

  useEffect(() => {
    let cancel = false
    setNotes([])
    setLoadingDay(true)
    const bounds = dayBounds(selected)
    api.entriesBetween(bounds.from, bounds.to)
      .then((data) => { if (!cancel) setNotes(data.entries || []) })
      .catch((err) => { if (!cancel) onToast(err.message) })
      .finally(() => { if (!cancel) setLoadingDay(false) })
    return () => { cancel = true }
  }, [api, selected, onToast])

  useEffect(() => {
    if (!lightbox) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') setLightbox(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightbox])

  function shift(delta) {
    const next = new Date(month.year, month.month + delta, 1)
    const cap = new Date(now.getFullYear(), now.getMonth(), 1)
    if (next > cap) return
    const oldest = new Date()
    oldest.setFullYear(oldest.getFullYear() - 30)
    if (next < new Date(oldest.getFullYear(), oldest.getMonth(), 1)) return
    setMonth({ year: next.getFullYear(), month: next.getMonth() })
  }

  function pick(date) {
    const key = todayKey(date)
    if (key > today) return
    setSelected(key)
    if (date.getFullYear() !== month.year || date.getMonth() !== month.month) {
      setMonth({ year: date.getFullYear(), month: date.getMonth() })
    }
  }

  const heading = formatDay(fromLocalParts(selected, '12:00').toISOString())

  async function confirmDelete() {
    if (!pendingDelete || deleting) return
    setDeleting(true)
    try {
      await onDelete(pendingDelete.id)
      const rest = notes.filter((note) => note.id !== pendingDelete.id)
      setNotes(rest)
      if (!rest.some((note) => note.author.id === me.user.id)) {
        setMarks((current) => current.filter((mark) => !(todayKey(new Date(mark.at)) === selected && mark.authorId === me.user.id)))
      }
      setPendingDelete(null)
    } catch {
      /* the toast already explains it */
    } finally {
      setDeleting(false)
    }
  }

  return (
    <main className="shell calendar">
      <header className="topbar">
        <button type="button" className="icon-btn" aria-label="Back to the notebook" onClick={onBack}><IconBack /></button>
        <p className="mark small">Calendar</p>
        <span className="icon-btn" aria-hidden="true" />
      </header>

      <div className="cal-nav">
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}><IconBack /></button>
        <h2>{monthTitle(month.year, month.month)}</h2>
        <button type="button" className="icon-btn cal-next" aria-label="Next month" onClick={() => shift(1)} disabled={currentMonth}>
          <IconBack />
        </button>
      </div>

      <div className="weekdays" aria-hidden="true">
        {WEEKDAYS.map((label, index) => <span className="weekday" key={index}>{label}</span>)}
      </div>
      <div className="month" aria-label={monthTitle(month.year, month.month)}>
        {weeks.map((week) => (
          <div className="week" key={todayKey(week[0])}>
            {week.map((date) => {
              const key = todayKey(date)
              const outside = date.getMonth() !== month.month
              const future = key > today
              const mark = byDay.get(key)
              const label = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(date)
              const who = [
                mark?.you ? 'you wrote' : '',
                mark?.them ? `${me.partner?.name || 'they'} wrote` : ''
              ].filter(Boolean).join(', ')
              return (
                <button
                  key={key}
                  type="button"
                  className={[
                    'day-btn',
                    outside ? 'outside' : '',
                    key === today ? 'today' : '',
                    key === selected ? 'selected' : ''
                  ].filter(Boolean).join(' ')}
                  aria-label={who ? `${label}, ${who}` : label}
                  aria-pressed={key === selected}
                  aria-current={key === today ? 'date' : undefined}
                  disabled={future}
                  onClick={() => pick(date)}
                >
                  <span className="num">{date.getDate()}</span>
                  <span className="dots" aria-hidden="true">
                    {mark?.you && <i className="you" />}
                    {mark?.them && <i className="them" />}
                  </span>
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <div className="cal-legend">
        <span><i className="swatch you" /> You</span>
        {me.partner && <span><i className="swatch them" /> {me.partner.name}</span>}
      </div>

      <section className="day-panel" aria-live="polite">
        <h2>{heading}</h2>
        {loadingDay && <p className="help">Looking through that day…</p>}
        {!loadingDay && notes.length === 0 && <p className="help">Nothing written this day.</p>}
        {!loadingDay && notes.map((entry) => {
          const mine = entry.author.id === me.user.id
          return (
            <article key={entry.id} className={mine ? 'entry mine' : 'entry'}>
              <div className="avatar" aria-hidden="true">{entry.author.name.slice(0, 1).toUpperCase()}</div>
              <div>
                <p className="entry-meta">
                  <span>{mine ? 'You' : entry.author.name}</span>
                  <time dateTime={entry.createdAt}>{formatTime(entry.createdAt)}</time>
                </p>
                {entry.replyTo && (
                  <p className="reply-quote">
                    <span>{entry.replyTo.mine ? 'You' : entry.replyTo.authorName}</span>
                    {entry.replyTo.body || 'A photo'}
                  </p>
                )}
                {entry.body && <p className="entry-body">{entry.body}</p>}
                {!mine && (
                  <div className="entry-actions">
                    <button type="button" className="textish" onClick={() => onReply(entry)}>Reply</button>
                  </div>
                )}
                {mine && (
                  <div className="entry-actions">
                    <button type="button" className="textish danger" onClick={() => setPendingDelete(entry)}>Delete</button>
                  </div>
                )}
                {entry.images.length > 0 && (
                  <div className={`photos count-${Math.min(entry.images.length, 6)}`}>
                    {entry.images.map((image) => (
                      <button
                        key={image.id}
                        type="button"
                        className="photo"
                        onClick={() => setLightbox({ url: image.url, alt: `Photo from ${entry.author.name}` })}
                      >
                        <img src={image.url} alt={`Photo from ${entry.author.name}`} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </article>
          )
        })}
        {selected <= today && (
          <button type="button" className="ghost wide" onClick={() => onCompose(selected)}>
            {notes.length > 0 ? 'Add another note' : selected === today ? 'Write for today' : 'Write for this day'}
          </button>
        )}
      </section>

      {pendingDelete && (
        <ConfirmDelete
          entry={pendingDelete}
          busy={deleting}
          onCancel={() => { if (!deleting) setPendingDelete(null) }}
          onConfirm={confirmDelete}
        />
      )}
      {lightbox && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label="Photo" onClick={() => setLightbox(null)}>
          <button type="button" className="icon-btn light-close" aria-label="Close photo">×</button>
          <img src={lightbox.url} alt={lightbox.alt} onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </main>
  )
}
