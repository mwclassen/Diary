const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isUuid(value) {
  return UUID.test(String(value || ''))
}

export function cleanName(value, label = 'Name') {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ')
  if (!name) return { error: `Enter a ${label.toLowerCase()}.` }
  if ([...name].length > 40) return { error: `${label} needs to be 40 characters or fewer.` }
  return { value: name }
}

export function cleanEmail(value) {
  const email = String(value ?? '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    return { error: 'Enter a valid email address.' }
  }
  return { value: email }
}

export function cleanPassword(value) {
  const password = String(value ?? '')
  if (password.length < 8) return { error: 'Use at least 8 characters.' }
  if (password.length > 200) return { error: 'That password is too long.' }
  return { value: password }
}

export function normalizeCode(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function cleanEmoji(value) {
  const emoji = String(value ?? '').trim()
  if (!emoji || [...emoji].length > 16 || emoji.length > 64) return null
  if (/[A-Za-z0-9]/u.test(emoji)) return null
  return emoji
}

export function sniffImage(buf) {
  if (!buf || buf.length < 32) return null
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' }
  }
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') {
    return { mime: 'image/png', ext: 'png' }
  }
  const gif = buf.toString('ascii', 0, 6)
  if (gif === 'GIF87a' || gif === 'GIF89a') return { mime: 'image/gif', ext: 'gif' }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' }
  }
  return null
}

export function cleanWhen(value) {
  if (value == null || value === '') return { value: null }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return { error: 'That date is not valid.' }
  if (date.getTime() > Date.now() + 2 * 60 * 1000) {
    return { error: 'Pick today or a day that has already happened.' }
  }
  const oldest = new Date()
  oldest.setFullYear(oldest.getFullYear() - 30)
  if (date < oldest) return { error: 'That date is too far back.' }
  return { value: date.toISOString() }
}

export function isUniqueViolation(err) {
  return err?.code === '23505' || /unique/i.test(err?.message || '')
}
