import { useEffect, useMemo, useRef, useState } from 'react'
import Calendar from './Calendar.jsx'
import ConfirmDelete from './ConfirmDelete.jsx'
import SpellArea from './SpellArea.jsx'
import { ago, earliestKey, formatCode, formatDay, formatTime, formatToday, fromLocalParts, groupEntries, partsFromIso, timeKey, todayKey } from './dates.js'
import { EMOJI_GROUPS, QUICK_REACTIONS } from './emoji.js'
import { IconCalendar, IconGear, IconPhoto, IconRefresh, IconSmile } from './icons.jsx'
import { prepareImage } from './images.js'
import { promptFor } from './prompts.js'

function partnerLine(me) {
  if (!me.partner) return 'Just you, for now'
  if (!me.partner.lastEntryAt) return `${me.partner.name} has not written yet`
  return `${me.partner.name} last wrote ${ago(me.partner.lastEntryAt)}`
}

function RichText({ text }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g)
  return parts.map((part, index) => (
    /^https?:\/\//.test(part)
      ? <a key={index} href={part} target="_blank" rel="noreferrer">{part}</a>
      : <span key={index}>{part}</span>
  ))
}

function mergeLatest(existing, latest) {
  const map = new Map(latest.map((entry) => [entry.id, entry]))
  const seen = new Set(existing.map((entry) => entry.id))
  const fresh = latest.filter((entry) => !seen.has(entry.id))
  const updated = existing.map((entry) => map.get(entry.id) || entry)
  return [...fresh, ...updated].sort((a, b) => {
    const delta = new Date(b.createdAt) - new Date(a.createdAt)
    if (delta) return delta
    return a.id < b.id ? 1 : -1
  })
}

function optimisticReaction(entry, emoji) {
  const reactions = entry.reactions.map((reaction) => ({ ...reaction }))
  const found = reactions.find((reaction) => reaction.emoji === emoji)
  if (found?.mine) {
    found.count -= 1
    found.mine = false
    return { ...entry, reactions: reactions.filter((reaction) => reaction.count > 0) }
  }
  if (found) {
    found.count += 1
    found.mine = true
    return { ...entry, reactions }
  }
  return { ...entry, reactions: [...reactions, { emoji, count: 1, mine: true }] }
}

function ReplyQuote({ reply }) {
  const text = reply.body || 'A photo'
  return (
    <p className="reply-quote">
      <span>{reply.mine ? 'You' : reply.authorName}</span>
      {text}
    </p>
  )
}

function EntryCard({ entry, mine, names, onReact, onSave, onAskDelete, onRemoveImage, onOpen, onReply }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(entry.body)
  const [draftDate, setDraftDate] = useState(() => partsFromIso(entry.createdAt).date)
  const [draftTime, setDraftTime] = useState(() => partsFromIso(entry.createdAt).time)
  const [reacting, setReacting] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!editing) {
      const parts = partsFromIso(entry.createdAt)
      setDraft(entry.body)
      setDraftDate(parts.date)
      setDraftTime(parts.time)
    }
  }, [entry.body, entry.createdAt, editing])

  function resetDraft() {
    const parts = partsFromIso(entry.createdAt)
    setDraft(entry.body)
    setDraftDate(parts.date)
    setDraftTime(parts.time)
    setEditing(false)
  }

  async function save(event) {
    event.preventDefault()
    if (!event.currentTarget.checkValidity()) {
      event.currentTarget.reportValidity()
      return
    }
    const when = fromLocalParts(draftDate, draftTime || '12:00')
    setBusy(true)
    try {
      await onSave(entry.id, { body: draft, when: when.toISOString() })
      setEditing(false)
    } finally {
      setBusy(false)
    }
  }

  const countClass = `photos count-${Math.min(entry.images.length, 6)}`

  return (
    <article className={mine ? 'entry mine' : 'entry'} id={`entry-${entry.id}`}>
      <div className="avatar" aria-hidden="true">{entry.author.name.slice(0, 1).toUpperCase()}</div>
      <div>
        <p className="entry-meta">
          <span>{mine ? 'You' : entry.author.name}</span>
          <time dateTime={entry.createdAt}>{formatTime(entry.createdAt)}</time>
          {entry.edited && <span className="edited">edited</span>}
        </p>
        {editing ? (
          <form onSubmit={save} className="edit-form">
            <SpellArea value={draft} onChange={setDraft} maxLength={8000} rows={4} ariaLabel="Edit note" names={names} />
            <div className="when">
              <label>
                <span>Date</span>
                <input type="date" value={draftDate} min={earliestKey()} max={todayKey()} onChange={(event) => setDraftDate(event.target.value)} required />
              </label>
              <label>
                <span>Time</span>
                <input type="time" value={draftTime} onChange={(event) => setDraftTime(event.target.value)} required />
              </label>
            </div>
            {entry.images.length > 0 && (
              <div className="previews">
                {entry.images.map((image) => (
                  <div className="shot" key={image.id}>
                    <img src={image.url} alt="" />
                    <button type="button" className="x" aria-label="Remove photo" onClick={() => onRemoveImage(entry.id, image.id)}>×</button>
                  </div>
                ))}
              </div>
            )}
            <div className="tools">
              <button type="button" className="textish" onClick={resetDraft}>Cancel</button>
              <span className="spacer" />
              <button className="primary" type="submit" disabled={busy}>Save</button>
            </div>
          </form>
        ) : (
          <>
            {entry.replyTo && <ReplyQuote reply={entry.replyTo} />}
            {entry.body && <p className="entry-body"><RichText text={entry.body} /></p>}
            {entry.images.length > 0 && (
              <div className={countClass}>
                {entry.images.map((image) => (
                  <button
                    key={image.id}
                    type="button"
                    className="photo"
                    onClick={() => onOpen({ url: image.url, alt: `Photo from ${entry.author.name}` })}
                  >
                    <img src={image.url} alt={`Photo from ${entry.author.name}`} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {!editing && (
          <>
            <div className="reactions">
              {entry.reactions.map((reaction) => (
                <button
                  key={reaction.emoji}
                  type="button"
                  className={reaction.mine ? 'reaction on' : 'reaction'}
                  aria-pressed={reaction.mine}
                  onClick={() => onReact(entry, reaction.emoji)}
                >
                  {reaction.emoji}{reaction.count > 1 ? ` ${reaction.count}` : ''}
                </button>
              ))}
              <button type="button" className="reaction" aria-expanded={reacting} aria-label="Add a reaction" onClick={() => setReacting((open) => !open)}>
                +
              </button>
            </div>
            {reacting && (
              <div className="quick-react">
                {QUICK_REACTIONS.map((emoji) => (
                  <button key={emoji} type="button" onClick={() => { setReacting(false); onReact(entry, emoji) }}>{emoji}</button>
                ))}
              </div>
            )}
            {(mine || onReply) && (
              <div className="entry-actions">
                {!mine && <button type="button" className="textish" onClick={() => onReply(entry)}>Reply</button>}
                {mine && <button type="button" className="textish" onClick={() => setEditing(true)}>Edit</button>}
                {mine && <button type="button" className="textish danger" onClick={() => onAskDelete(entry)}>Delete</button>}
              </div>
            )}
          </>
        )}
      </div>
    </article>
  )
}

export default function Journal({ api, me, setMe, onOpenSettings, onSignedOut, onToast }) {
  const [entries, setEntries] = useState([])
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [offline, setOffline] = useState(false)
  const [text, setText] = useState('')
  const [images, setImages] = useState([])
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [lightbox, setLightbox] = useState(null)
  const [screen, setScreen] = useState('feed')
  const [noteDate, setNoteDate] = useState(() => todayKey())
  const [noteTime, setNoteTime] = useState(() => timeKey())
  const [pendingDelete, setPendingDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [replyingTo, setReplyingTo] = useState(null)
  const box = useRef(null)
  const fileRef = useRef(null)
  const entriesRef = useRef(entries)
  const meRef = useRef(me)
  const loadedRef = useRef(false)
  entriesRef.current = entries
  meRef.current = me
  const prompt = promptFor(/^\d{4}-\d{2}-\d{2}$/.test(noteDate) ? fromLocalParts(noteDate, '12:00') : new Date())
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true

  function replaceEntry(entry) {
    setEntries((current) => mergeLatest(current.filter((item) => item.id !== entry.id), [entry]))
  }

  function chooseDate(value) {
    setNoteDate(value)
    if (value && value !== todayKey()) setNoteTime('12:00')
    else setNoteTime(timeKey())
  }

  function beginReply(entry) {
    const body = entry.body?.trim()
    setReplyingTo({
      id: entry.id,
      name: entry.author.name,
      snippet: body ? (body.length > 80 ? `${body.slice(0, 80)}…` : body) : (entry.images?.length ? 'A photo' : 'A note')
    })
    setNoteDate(todayKey())
    setNoteTime(timeKey())
    setScreen('feed')
    requestAnimationFrame(() => {
      document.getElementById('composer')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      box.current?.focus()
    })
  }

  function composeOn(dateKey) {
    setNoteDate(dateKey)
    setNoteTime(dateKey === todayKey() ? timeKey() : '12:00')
    setScreen('feed')
    requestAnimationFrame(() => {
      document.getElementById('composer')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      box.current?.focus()
    })
  }

  async function loadFirst() {
    try {
      const page = await api.entries()
      setEntries(page.entries)
      setCursor(page.nextCursor)
      setOffline(false)
      loadedRef.current = true
    } catch (err) {
      if (err.offline) setOffline(true)
      else onToast(err.message)
    } finally {
      setLoading(false)
    }
  }

  async function refresh() {
    try {
      const [profile, page] = await Promise.all([api.me(), api.entries()])
      setMe(profile)
      setOffline(false)
      const current = entriesRef.current
      const known = new Set(current.map((entry) => entry.id))
      const fresh = page.entries.filter((entry) => !known.has(entry.id) && entry.author.id !== profile.user.id)
      if (loadedRef.current && fresh.length) {
        const name = fresh[0].author.name
        onToast(fresh.length === 1 ? `${name} shared a note` : `${name} shared notes`)
      }
      setEntries(mergeLatest(current, page.entries))
      loadedRef.current = true
    } catch (err) {
      if (err.offline) setOffline(true)
    }
  }

  useEffect(() => {
    loadFirst()
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') refresh()
    }, 25000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    const onMessage = (event) => {
      if (event.data?.type === 'refresh') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      navigator.serviceWorker?.removeEventListener('message', onMessage)
    }
  }, [])

  useEffect(() => {
    if (!lightbox) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') setLightbox(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightbox])

  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 280)}px`
  }, [text])

  const imagesRef = useRef(images)
  imagesRef.current = images
  useEffect(() => () => {
    imagesRef.current.forEach((image) => URL.revokeObjectURL(image.url))
  }, [])

  function insertEmoji(emoji) {
    const el = box.current
    if (!el) return
    const start = el.selectionStart ?? el.value.length
    const end = el.selectionEnd ?? el.value.length
    const next = el.value.slice(0, start) + emoji + el.value.slice(end)
    el.value = next
    setText(next)
    requestAnimationFrame(() => {
      el.focus()
      const pos = start + emoji.length
      el.setSelectionRange(pos, pos)
    })
  }

  async function addFiles(list) {
    const room = 6 - images.length
    const picked = [...list].slice(0, room)
    if ([...list].length > room) onToast('You can add up to 6 photos.')
    if (!picked.length) return
    setPreparing(true)
    try {
      const prepared = []
      for (const file of picked) prepared.push(await prepareImage(file))
      setImages((current) => [
        ...current,
        ...prepared.map((file) => ({ file, url: URL.createObjectURL(file) }))
      ])
    } catch (err) {
      onToast(err.message)
    } finally {
      setPreparing(false)
    }
  }

  function removePreview(url) {
    setImages((current) => {
      const target = current.find((image) => image.url === url)
      if (target) URL.revokeObjectURL(target.url)
      return current.filter((image) => image.url !== url)
    })
  }

  async function publish(bodyText) {
    if (sending || preparing) return
    if (!bodyText.trim() && images.length === 0) return
    const when = fromLocalParts(noteDate, noteTime || '12:00')
    if (!noteDate || noteDate < earliestKey() || noteDate > todayKey() || Number.isNaN(when.getTime()) || when.getTime() > Date.now() + 2 * 60 * 1000) {
      onToast('Pick today or a day that has already happened.')
      return
    }
    const answering = replyingTo
    setSending(true)
    try {
      const form = new FormData()
      form.append('body', bodyText)
      form.append('when', when.toISOString())
      if (answering) form.append('replyTo', answering.id)
      images.forEach((image) => form.append('images', image.file))
      const { entry } = await api.createEntry(form)
      images.forEach((image) => URL.revokeObjectURL(image.url))
      setImages([])
      setText('')
      setEmojiOpen(false)
      setReplyingTo(null)
      if (noteDate === todayKey()) setNoteTime(timeKey())
      else {
        const next = new Date(when.getTime() + 60 * 1000)
        if (todayKey(next) === noteDate) setNoteTime(timeKey(next))
      }
      setEntries((current) => mergeLatest(current, [entry]))
      onToast(answering ? 'Reply sent.' : 'Saved. You can write another for this day.')
      requestAnimationFrame(() => box.current?.focus())
    } catch (err) {
      onToast(err.message)
    } finally {
      setSending(false)
    }
  }

  function share(event) {
    event.preventDefault()
    publish(text)
  }

  function replyWithEmoji(emoji) {
    if (text.trim() || images.length) insertEmoji(emoji)
    else publish(emoji)
  }

  async function onReact(entry, emoji) {
    const previous = entry
    setEntries((current) => current.map((item) => item.id === entry.id ? optimisticReaction(item, emoji) : item))
    try {
      const { entry: next } = await api.react(entry.id, emoji)
      replaceEntry(next)
    } catch (err) {
      replaceEntry(previous)
      onToast(err.message)
    }
  }

  async function onSave(id, payload) {
    try {
      const { entry } = await api.updateEntry(id, payload)
      replaceEntry(entry)
    } catch (err) {
      onToast(err.message)
      throw err
    }
  }

  async function onDelete(id) {
    try {
      await api.deleteEntry(id)
      setEntries((current) => current.filter((entry) => entry.id !== id))
    } catch (err) {
      onToast(err.message)
      throw err
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleting) return
    setDeleting(true)
    try {
      await onDelete(pendingDelete.id)
      setPendingDelete(null)
    } catch {
      /* the toast already explains it */
    } finally {
      setDeleting(false)
    }
  }

  async function onRemoveImage(entryId, imageId) {
    try {
      const { entry } = await api.deleteImage(entryId, imageId)
      replaceEntry(entry)
    } catch (err) {
      onToast(err.message)
    }
  }

  async function loadMore() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page = await api.entries(cursor)
      setEntries((current) => mergeLatest(current, page.entries))
      setCursor(page.nextCursor)
      setOffline(false)
    } catch (err) {
      onToast(err.message)
    } finally {
      setLoadingMore(false)
    }
  }

  async function copyCode() {
    const code = formatCode(me.household.joinCode)
    try {
      await navigator.clipboard.writeText(code)
      onToast('Code copied')
    } catch {
      onToast(code)
    }
  }

  async function signOut() {
    try {
      await api.logout()
      onSignedOut()
    } catch (err) {
      onToast(err.message)
    }
  }

  const spellNames = useMemo(
    () => [me.user.name, me.partner?.name].filter(Boolean),
    [me.user.name, me.partner?.name]
  )
  const groups = groupEntries(entries)
  const filing = noteDate && noteDate !== todayKey() && /^\d{4}-\d{2}-\d{2}$/.test(noteDate)
    ? formatDay(fromLocalParts(noteDate, noteTime || '12:00').toISOString())
    : ''

  if (screen === 'calendar') {
    return (
      <Calendar
        api={api}
        me={me}
        initialDate={noteDate}
        onBack={() => setScreen('feed')}
        onCompose={composeOn}
        onReply={beginReply}
        onDelete={onDelete}
        onToast={onToast}
      />
    )
  }

  return (
    <main className="shell">
      <a className="skip" href="#composer">Skip to the note</a>
      <header className="topbar">
        <div>
          <p className="mark">{me.household.name}</p>
          <p className="sub">{formatToday()}</p>
          <p className="sub partner">{partnerLine(me)}</p>
          <button type="button" className="textish signout" onClick={signOut}>Sign out</button>
        </div>
        <div className="top-actions">
          <button type="button" className="icon-btn" aria-label="Calendar" onClick={() => setScreen('calendar')}><IconCalendar /></button>
          <button type="button" className="icon-btn" aria-label="Refresh" onClick={refresh}><IconRefresh /></button>
          <button type="button" className="icon-btn" aria-label="Settings" onClick={onOpenSettings}><IconGear /></button>
        </div>
      </header>

      {!standalone && (
        <button type="button" className="textish install-hint" onClick={onOpenSettings}>Install on this device</button>
      )}
      {offline && <p className="offline">You appear to be offline. Notes will show again when the connection returns.</p>}

      {me.household.joinCode && (
        <section className="invite">
          <p>When they are ready, they can join with this code.</p>
          <button type="button" className="code" onClick={copyCode}>{formatCode(me.household.joinCode)}</button>
          <p className="help">Tap to copy</p>
        </section>
      )}

      <form id="composer" className="composer" onSubmit={share} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
        event.preventDefault()
        if (event.dataTransfer.files?.length) addFiles(event.dataTransfer.files)
      }}>
        <label className="sr" htmlFor="note">Note</label>
        <div className="when">
          <label>
            <span>Date</span>
            <input type="date" value={noteDate} min={earliestKey()} max={todayKey()} onChange={(event) => chooseDate(event.target.value)} />
          </label>
          <label>
            <span>Time</span>
            <input type="time" value={noteTime} onChange={(event) => setNoteTime(event.target.value)} />
          </label>
        </div>
        {filing && !replyingTo && <p className="help tight">This note will sit on {filing}.</p>}
        {replyingTo && (
          <div className="replying">
            <p className="who">Replying to {replyingTo.name}</p>
            <button type="button" className="textish reply-cancel" aria-label="Cancel reply" onClick={() => setReplyingTo(null)}>×</button>
            <p className="snippet">{replyingTo.snippet}</p>
            <div className="quick-react">
              {QUICK_REACTIONS.map((emoji) => (
                <button key={emoji} type="button" aria-label={`Reply with ${emoji}`} disabled={sending} onClick={() => replyWithEmoji(emoji)}>{emoji}</button>
              ))}
            </div>
          </div>
        )}
        <SpellArea
          id="note"
          ref={box}
          value={text}
          onChange={setText}
          rows={3}
          maxLength={8000}
          placeholder={replyingTo ? 'A reply, or tap an emoji' : prompt}
          names={spellNames}
          onPaste={(event) => {
            const files = [...event.clipboardData.files].filter((file) => file.type.startsWith('image/'))
            if (files.length) {
              event.preventDefault()
              addFiles(files)
            }
          }}
        />
        {images.length > 0 && (
          <div className="previews">
            {images.map((image) => (
              <div className="shot" key={image.url}>
                <img src={image.url} alt="" />
                <button type="button" className="x" aria-label="Remove photo" onClick={() => removePreview(image.url)}>×</button>
              </div>
            ))}
          </div>
        )}
        {emojiOpen && (
          <div className="emoji-panel">
            {EMOJI_GROUPS.map((group) => (
              <div className="emoji-group" key={group.label}>
                <p className="emoji-label">{group.label}</p>
                <div className="emoji-grid">
                  {group.emojis.map((emoji) => (
                    <button key={emoji} type="button" onClick={() => insertEmoji(emoji)}>{emoji}</button>
                  ))}
                </div>
              </div>
            ))}
            <p className="help">Your phone's emoji keyboard works in the note too.</p>
          </div>
        )}
        <div className="tools">
          <button type="button" className="icon-btn" aria-label="Add an emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((open) => !open)}>
            <IconSmile />
          </button>
          <button type="button" className="icon-btn" aria-label="Add a photo" onClick={() => fileRef.current?.click()} disabled={preparing}>
            <IconPhoto />
          </button>
          <input
            ref={fileRef}
            className="file"
            type="file"
            accept="image/*"
            multiple
            onChange={(event) => {
              if (event.target.files?.length) addFiles(event.target.files)
              event.target.value = ''
            }}
          />
          <span className="spacer" />
          <button className="primary" type="submit" disabled={sending || preparing || (!text.trim() && images.length === 0)}>
            {sending ? (replyingTo ? 'Replying…' : 'Sharing…') : preparing ? 'Preparing…' : replyingTo ? 'Reply' : 'Share'}
          </button>
        </div>
      </form>

      {loading && <p className="help center">Opening the notebook…</p>}
      {!loading && entries.length === 0 && (
        <div className="empty">
          <div className="glyph" aria-hidden="true"><span /><span /></div>
          <p>This notebook is still blank.</p>
          <p className="help">Leave the first note.</p>
        </div>
      )}
      {groups.map((group) => (
        <section key={group.key}>
          <h2 className="day">{group.label}</h2>
          {group.entries.map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              mine={entry.author.id === me.user.id}
              names={spellNames}
              onReact={onReact}
              onSave={onSave}
              onAskDelete={setPendingDelete}
              onReply={beginReply}
              onRemoveImage={onRemoveImage}
              onOpen={setLightbox}
            />
          ))}
        </section>
      ))}
      {cursor && (
        <button type="button" className="ghost more" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Looking…' : 'Earlier notes'}
        </button>
      )}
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
