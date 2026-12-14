function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function formatTime(iso) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
}

export function formatDay(iso) {
  const date = new Date(iso)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (sameDay(date, today)) return 'Today'
  if (sameDay(date, yesterday)) return 'Yesterday'
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined
  }).format(date)
}

export function formatToday() {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  }).format(new Date())
}

export function ago(iso) {
  if (!iso) return ''
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days}d ago`
  return formatDay(iso)
}

export function groupEntries(entries) {
  const groups = []
  for (const entry of entries) {
    const key = new Date(entry.createdAt).toDateString()
    let group = groups.find((item) => item.key === key)
    if (!group) {
      group = { key, label: formatDay(entry.createdAt), entries: [] }
      groups.push(group)
    }
    group.entries.push(entry)
  }
  return groups
}

export function todayKey(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function timeKey(date = new Date()) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function fromLocalParts(dateStr, timeStr = '12:00') {
  const [year, month, day] = String(dateStr || '').split('-').map(Number)
  const [hour, minute] = String(timeStr || '12:00').split(':').map(Number)
  return new Date(year, (month || 1) - 1, day || 1, hour || 0, minute || 0, 0, 0)
}

export function partsFromIso(iso) {
  const date = new Date(iso)
  return { date: todayKey(date), time: timeKey(date) }
}

export function dayBounds(dateStr) {
  const start = fromLocalParts(dateStr, '00:00')
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { from: start.toISOString(), to: end.toISOString() }
}

export function monthBounds(year, month) {
  return {
    from: new Date(year, month, 1).toISOString(),
    to: new Date(year, month + 1, 1).toISOString()
  }
}

export function monthWeeks(year, month) {
  const first = new Date(year, month, 1)
  const start = new Date(year, month, 1 - first.getDay())
  const weeks = []
  for (let week = 0; week < 6; week += 1) {
    const days = []
    for (let offset = 0; offset < 7; offset += 1) {
      const date = new Date(start)
      date.setDate(start.getDate() + week * 7 + offset)
      days.push(date)
    }
    if (days.some((date) => date.getMonth() === month)) weeks.push(days)
  }
  return weeks
}

export function earliestKey() {
  const date = new Date()
  date.setFullYear(date.getFullYear() - 30)
  return todayKey(date)
}

export function formatCode(code) {
  const clean = String(code || '').replace(/[^a-zA-Z0-9]/g, '')
  if (clean.length < 5) return clean
  return `${clean.slice(0, 4)}-${clean.slice(4)}`
}
