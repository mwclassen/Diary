const base = process.env.SMOKE_URL || 'http://127.0.0.1:3000'
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) {
  console.error('Smoke tests only run against localhost.')
  process.exit(1)
}

const stamp = Date.now()
const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCwAA//2Q==',
  'base64'
)

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function call(cookie, path, { method = 'GET', body, form } = {}) {
  const headers = { 'X-Ours': '1' }
  if (cookie) headers.Cookie = cookie
  let payload
  if (form) payload = form
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  let response
  try {
    response = await fetch(base + path, { method, headers, body: payload })
  } catch {
    console.error(`Could not reach ${base}. Start the app with npm run dev, then run npm run smoke.`)
    process.exit(1)
  }
  const text = await response.text()
  let data = null
  if (text) {
    try { data = JSON.parse(text) } catch { data = text }
  }
  const setCookie = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
  const nextCookie = setCookie.length ? setCookie.map((item) => item.split(';')[0]).join('; ') : cookie
  return { status: response.status, data, cookie: nextCookie, type: response.headers.get('content-type') || '' }
}

const health = await call('', '/api/health')
assert(health.status === 200 && health.data.ok, 'health check failed')

const alex = await call('', '/api/auth/register', {
  method: 'POST',
  body: { name: 'Alex', email: `alex-${stamp}@example.com`, password: 'notebook-pass', householdName: 'Kitchen table' }
})
assert(alex.status === 201, `register failed: ${JSON.stringify(alex.data)}`)
assert(alex.data.household.joinCode?.length === 8, 'join code missing')
assert(alex.data.partner === null, 'new notebook should have no partner')

const badLogin = await call('', '/api/auth/login', {
  method: 'POST',
  body: { email: `alex-${stamp}@example.com`, password: 'wrong-password' }
})
assert(badLogin.status === 401, 'wrong password should be rejected')

const maya = await call('', '/api/auth/register', {
  method: 'POST',
  body: { name: 'Maya', email: `maya-${stamp}@example.com`, password: 'notebook-pass', joinCode: alex.data.household.joinCode }
})
assert(maya.status === 201, `join failed: ${JSON.stringify(maya.data)}`)
assert(maya.data.partner?.name === 'Alex', 'partner name missing after join')

const third = await call('', '/api/auth/register', {
  method: 'POST',
  body: { name: 'Sam', email: `sam-${stamp}@example.com`, password: 'notebook-pass', joinCode: alex.data.household.joinCode }
})
assert(third.status === 400, 'a third person should not be able to join')

const blocked = await fetch(base + '/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'a@b.co', password: '12345678' })
})
assert(blocked.status === 400, 'requests without the app header should be blocked')

const form = new FormData()
form.append('body', 'The light in the kitchen ✨')
form.append('images', new Blob([jpeg], { type: 'image/jpeg' }), 'photo.jpg')
const posted = await call(alex.cookie, '/api/entries', { method: 'POST', form })
assert(posted.status === 201, `post failed: ${JSON.stringify(posted.data)}`)
assert(posted.data.entry.body.includes('✨'), 'emoji was not saved')
assert(posted.data.entry.images.length === 1, 'photo was not saved')

const image = await call(maya.cookie, posted.data.entry.images[0].url)
assert(image.status === 200 && image.type.includes('image/jpeg'), 'partner could not open the photo')
const hidden = await call('', posted.data.entry.images[0].url)
assert(hidden.status === 401, 'photo should require a sign-in')

const seen = await call(maya.cookie, '/api/entries')
assert(seen.data.entries.some((entry) => entry.id === posted.data.entry.id), 'partner cannot see the note')

const reaction = await call(maya.cookie, `/api/entries/${posted.data.entry.id}/reactions`, {
  method: 'POST',
  body: { emoji: '❤️' }
})
assert(reaction.status === 200 && reaction.data.entry.reactions.some((item) => item.emoji === '❤️' && item.mine), 'reaction failed')

const removed = await call(maya.cookie, `/api/entries/${posted.data.entry.id}/reactions`, {
  method: 'POST',
  body: { emoji: '❤️' }
})
assert(removed.status === 200 && !removed.data.entry.reactions.some((item) => item.mine), 'reaction did not toggle off')

const edited = await call(alex.cookie, `/api/entries/${posted.data.entry.id}`, {
  method: 'PATCH',
  body: { body: 'The light in the kitchen, later' }
})
assert(edited.status === 200 && edited.data.entry.body.includes('later'), 'edit failed')

const forbidden = await call(maya.cookie, `/api/entries/${posted.data.entry.id}`, { method: 'DELETE' })
assert(forbidden.status === 403, 'partner should not delete the note')

const second = await call(alex.cookie, '/api/entries', {
  method: 'POST',
  body: undefined,
  form: (() => {
    const next = new FormData()
    next.append('body', 'A second note')
    return next
  })()
})
assert(second.status === 201, 'second note failed')

const page = await call(alex.cookie, '/api/entries?limit=1')
assert(page.data.entries.length === 1 && page.data.nextCursor, 'pagination did not page')
const older = await call(alex.cookie, `/api/entries?limit=1&before=${page.data.nextCursor}`)
assert(older.data.entries.length === 1 && older.data.entries[0].id !== page.data.entries[0].id, 'older page failed')

const empty = await call(alex.cookie, '/api/entries', {
  method: 'POST',
  form: (() => {
    const next = new FormData()
    next.append('body', '   ')
    return next
  })()
})
assert(empty.status === 400, 'blank notes should be rejected')

console.log('Smoke passed.')
