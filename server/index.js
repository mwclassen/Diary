import crypto from 'crypto'
import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'
import bcrypt from 'bcryptjs'
import cookieParser from 'cookie-parser'
import express from 'express'
import helmet from 'helmet'
import multer from 'multer'
import { close, initDb, PATHS, query, transaction } from './db.js'
import { env } from './env.js'
import { initPush, notifyPartner, pushPublicKey } from './push.js'
import {
  cleanEmoji,
  cleanEmail,
  cleanName,
  cleanPassword,
  cleanWhen,
  isUniqueViolation,
  isUuid,
  normalizeCode,
  sniffImage
} from './validate.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.join(__dirname, '..', 'dist')
const distIndex = path.join(distDir, 'index.html')
const SIXTY_DAYS = 60 * 24 * 60 * 60 * 1000
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const buckets = new Map()
const dummyHash = bcrypt.hashSync('ours-not-a-password', 10)

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 6 }
})

function makeCode() {
  const bytes = crypto.randomBytes(8)
  let out = ''
  for (let i = 0; i < 8; i++) out += ALPHABET[bytes[i] % ALPHABET.length]
  return out
}

function cookieOptions() {
  const flag = env('COOKIE_SECURE')
  const secure = flag ? flag === 'true' : process.env.NODE_ENV === 'production'
  return { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: SIXTY_DAYS }
}

function limited(key, limit, windowMs) {
  const now = Date.now()
  const hits = (buckets.get(key) || []).filter((stamp) => now - stamp < windowMs)
  if (hits.length >= limit) {
    buckets.set(key, hits)
    return true
  }
  hits.push(now)
  buckets.set(key, hits)
  if (buckets.size > 5000) buckets.clear()
  return false
}

function uniqueField(err) {
  const blob = `${err?.constraint || ''} ${err?.detail || ''} ${err?.message || ''}`
  if (/email/i.test(blob)) return 'email'
  if (/join_code/i.test(blob)) return 'code'
  return ''
}

function iso(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)
}

async function profile(userId) {
  const { rows } = await query(
    `SELECT u.id, u.name, u.email, u.household_id, h.name AS household_name, h.join_code,
            (SELECT COUNT(*)::int FROM users m WHERE m.household_id = u.household_id) AS member_count
     FROM users u
     JOIN households h ON h.id = u.household_id
     WHERE u.id = $1`,
    [userId]
  )
  const user = rows[0]
  if (!user) return null
  const partners = await query(
    `SELECT p.id, p.name,
            (SELECT MAX(e.created_at) FROM entries e WHERE e.author_id = p.id) AS last_entry_at
     FROM users p
     WHERE p.household_id = $1 AND p.id <> $2
     ORDER BY p.created_at ASC
     LIMIT 1`,
    [user.household_id, user.id]
  )
  const partner = partners.rows[0]
  const memberCount = Number(user.member_count)
  return {
    user: { id: user.id, name: user.name, email: user.email },
    household: {
      name: user.household_name,
      memberCount,
      joinCode: memberCount < 2 ? user.join_code : null
    },
    partner: partner
      ? { id: partner.id, name: partner.name, lastEntryAt: iso(partner.last_entry_at) }
      : null
  }
}

async function requireUser(req, res, next) {
  try {
    const sid = req.cookies?.ours_session
    if (!sid) return res.status(401).json({ error: 'Please sign in.' })
    const { rows } = await query(
      `SELECT u.id, u.name, u.email, u.household_id, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.expires_at > now()`,
      [sid]
    )
    const user = rows[0]
    if (!user) return res.status(401).json({ error: 'Please sign in.' })
    if (new Date(user.expires_at).getTime() - Date.now() < 7 * 24 * 60 * 60 * 1000) {
      await query('UPDATE sessions SET expires_at = $1 WHERE id = $2', [
        new Date(Date.now() + SIXTY_DAYS).toISOString(),
        sid
      ])
      res.cookie('ours_session', sid, cookieOptions())
    }
    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      household_id: user.household_id
    }
    next()
  } catch (err) {
    next(err)
  }
}

async function startSession(res, userId) {
  const id = crypto.randomBytes(32).toString('base64url')
  await query('INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)', [
    id,
    userId,
    new Date(Date.now() + SIXTY_DAYS).toISOString()
  ])
  res.cookie('ours_session', id, cookieOptions())
}

async function attach(rows, userId) {
  if (!rows.length) return []
  const ids = rows.map((row) => row.id)
  const marks = ids.map((_, index) => `$${index + 1}`).join(', ')
  const images = await query(
    `SELECT id, entry_id FROM images WHERE entry_id IN (${marks}) ORDER BY created_at ASC, id ASC`,
    ids
  )
  const reactions = await query(
    `SELECT entry_id, user_id, emoji FROM reactions WHERE entry_id IN (${marks}) ORDER BY created_at ASC`,
    ids
  )
  const imagesByEntry = new Map()
  for (const image of images.rows) {
    const list = imagesByEntry.get(image.entry_id) || []
    list.push({ id: image.id, url: `/media/${image.id}` })
    imagesByEntry.set(image.entry_id, list)
  }
  const reactionsByEntry = new Map()
  for (const reaction of reactions.rows) {
    const list = reactionsByEntry.get(reaction.entry_id) || []
    const found = list.find((item) => item.emoji === reaction.emoji)
    if (found) {
      found.count += 1
      found.mine = found.mine || reaction.user_id === userId
    } else {
      list.push({ emoji: reaction.emoji, count: 1, mine: reaction.user_id === userId })
    }
    reactionsByEntry.set(reaction.entry_id, list)
  }
  return rows.map((row) => {
    const created = new Date(row.created_at).getTime()
    const updated = new Date(row.updated_at).getTime()
    return {
      id: row.id,
      body: row.body,
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
      edited: updated - created > 60 * 1000,
      author: { id: row.author_id, name: row.author_name },
      images: imagesByEntry.get(row.id) || [],
      reactions: reactionsByEntry.get(row.id) || [],
      replyTo: row.reply_to && row.parent_author_id ? {
        id: row.reply_to,
        body: String(row.parent_body || '').trim().slice(0, 140),
        authorName: row.parent_author_name,
        mine: row.parent_author_id === userId
      } : null
    }
  })
}

async function fetchEntries(user, { beforeId, limit, id, from, to }) {
  const params = [user.household_id]
  let where = 'e.household_id = $1'
  if (id) {
    params.push(id)
    where += ` AND e.id = $${params.length}`
  }
  if (from) {
    params.push(from)
    where += ` AND e.created_at >= $${params.length}`
  }
  if (to) {
    params.push(to)
    where += ` AND e.created_at < $${params.length}`
  }
  if (beforeId) {
    params.push(beforeId)
    where += ` AND (e.created_at, e.id) < (
      SELECT created_at, id FROM entries WHERE id = $${params.length} AND household_id = $1
    )`
  }
  params.push(limit)
  const { rows } = await query(
    `SELECT e.id, e.body, e.created_at, e.updated_at, e.author_id, u.name AS author_name,
            e.reply_to, p.body AS parent_body, p.author_id AS parent_author_id, pu.name AS parent_author_name
     FROM entries e
     JOIN users u ON u.id = e.author_id
     LEFT JOIN entries p ON p.id = e.reply_to AND p.household_id = e.household_id
     LEFT JOIN users pu ON pu.id = p.author_id
     WHERE ${where}
     ORDER BY e.created_at DESC, e.id DESC
     LIMIT $${params.length}`,
    params
  )
  return attach(rows, user.id)
}

async function oneEntry(user, id) {
  const entries = await fetchEntries(user, { id, limit: 1 })
  return entries[0] || null
}

function withImages(req, res, next) {
  upload.array('images', 6)(req, res, (err) => (err ? next(err) : next()))
}

const app = express()
app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      fontSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      connectSrc: ["'self'"],
      workerSrc: ["'self'"],
      manifestSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"]
    }
  }
}))
app.use((req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  next()
})
app.use(express.json({ limit: '100kb' }))
app.use(cookieParser())

const api = express.Router()
api.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next()
  if (req.get('X-Ours') !== '1') return res.status(400).json({ error: 'Blocked request.' })
  next()
})

api.get('/health', wrap(async (req, res) => {
  await query('SELECT 1 AS ok')
  res.json({ ok: true })
}))

api.post('/auth/register', wrap(async (req, res) => {
  if (limited(`register:${req.ip}`, 8, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many attempts. Wait a little and try again.' })
  }
  const name = cleanName(req.body?.name, 'Your name')
  if (name.error) return res.status(400).json({ error: name.error })
  const email = cleanEmail(req.body?.email)
  if (email.error) return res.status(400).json({ error: email.error })
  const password = cleanPassword(req.body?.password)
  if (password.error) return res.status(400).json({ error: password.error })

  const userId = crypto.randomUUID()
  const passwordHash = await bcrypt.hash(password.value, 10)
  const joining = String(req.body?.joinCode || '').trim()

  if (joining) {
    const code = normalizeCode(joining)
    if (code.length !== 8) return res.status(400).json({ error: 'Enter the 8-character code.' })
    try {
      await transaction(async (q) => {
        const household = await q('SELECT id FROM households WHERE join_code = $1 FOR UPDATE', [code])
        if (!household.rows[0]) {
          const err = new Error('That code does not match a notebook.')
          err.status = 400
          throw err
        }
        const members = await q('SELECT id FROM users WHERE household_id = $1 FOR UPDATE', [household.rows[0].id])
        if (members.rows.length >= 2) {
          const err = new Error('That notebook already has two people.')
          err.status = 400
          throw err
        }
        await q(
          'INSERT INTO users (id, household_id, name, email, password_hash) VALUES ($1, $2, $3, $4, $5)',
          [userId, household.rows[0].id, name.value, email.value, passwordHash]
        )
      })
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message })
      if (isUniqueViolation(err)) {
        return res.status(409).json({ error: 'An account with that email already exists. Sign in instead.' })
      }
      throw err
    }
  } else {
    const householdName = cleanName(String(req.body?.householdName || '').trim() || 'Ours', 'Notebook name')
    if (householdName.error) return res.status(400).json({ error: householdName.error })
    const householdId = crypto.randomUUID()
    let created = false
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      try {
        await transaction(async (q) => {
          await q('INSERT INTO households (id, name, join_code) VALUES ($1, $2, $3)', [
            householdId,
            householdName.value,
            makeCode()
          ])
          await q(
            'INSERT INTO users (id, household_id, name, email, password_hash) VALUES ($1, $2, $3, $4, $5)',
            [userId, householdId, name.value, email.value, passwordHash]
          )
        })
        created = true
      } catch (err) {
        if (isUniqueViolation(err) && uniqueField(err) === 'code') continue
        if (isUniqueViolation(err)) {
          return res.status(409).json({ error: 'An account with that email already exists. Sign in instead.' })
        }
        throw err
      }
    }
    if (!created) return res.status(500).json({ error: 'Could not create the notebook. Try again.' })
  }

  await startSession(res, userId)
  res.status(201).json(await profile(userId))
}))

api.post('/auth/login', wrap(async (req, res) => {
  if (limited(`login:${req.ip}`, 10, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many attempts. Wait a little and try again.' })
  }
  const email = cleanEmail(req.body?.email)
  const password = String(req.body?.password || '')
  if (email.error || !password) {
    return res.status(401).json({ error: "That email and password don't match." })
  }
  const { rows } = await query('SELECT id, password_hash FROM users WHERE email = $1', [email.value])
  const user = rows[0]
  const matches = await bcrypt.compare(password, user?.password_hash || dummyHash)
  if (!user || !matches) return res.status(401).json({ error: "That email and password don't match." })
  await startSession(res, user.id)
  res.json(await profile(user.id))
}))

api.post('/auth/logout', wrap(async (req, res) => {
  const sid = req.cookies?.ours_session
  if (sid) await query('DELETE FROM sessions WHERE id = $1', [sid])
  const options = cookieOptions()
  res.clearCookie('ours_session', { ...options, maxAge: 0 })
  res.status(204).end()
}))

api.get('/me', requireUser, wrap(async (req, res) => {
  res.json(await profile(req.user.id))
}))

api.patch('/me', requireUser, wrap(async (req, res) => {
  const hasName = Object.prototype.hasOwnProperty.call(req.body || {}, 'name')
  const hasPassword = Object.prototype.hasOwnProperty.call(req.body || {}, 'newPassword')
  if (!hasName && !hasPassword) return res.status(400).json({ error: 'Nothing to update.' })
  if (hasName) {
    const name = cleanName(req.body.name, 'Your name')
    if (name.error) return res.status(400).json({ error: name.error })
    await query('UPDATE users SET name = $1 WHERE id = $2', [name.value, req.user.id])
    req.user.name = name.value
  }
  if (hasPassword) {
    const next = cleanPassword(req.body.newPassword)
    if (next.error) return res.status(400).json({ error: next.error })
    const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id])
    const matches = await bcrypt.compare(String(req.body.currentPassword || ''), rows[0].password_hash)
    if (!matches) return res.status(400).json({ error: 'Current password does not match.' })
    const hash = await bcrypt.hash(next.value, 10)
    await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id])
    const sid = req.cookies?.ours_session
    await query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.user.id, sid || ''])
  }
  res.json(await profile(req.user.id))
}))

api.patch('/household', requireUser, wrap(async (req, res) => {
  const name = cleanName(req.body?.name, 'Notebook name')
  if (name.error) return res.status(400).json({ error: name.error })
  await query('UPDATE households SET name = $1 WHERE id = $2', [name.value, req.user.household_id])
  res.json(await profile(req.user.id))
}))

api.get('/entries', requireUser, wrap(async (req, res) => {
  let limit = Number(req.query.limit || 30)
  if (!Number.isInteger(limit) || limit < 1) limit = 30
  limit = Math.min(limit, 30)
  const beforeId = req.query.before ? String(req.query.before) : ''
  if (beforeId && !isUuid(beforeId)) return res.status(400).json({ error: 'That page is not valid.' })
  const from = req.query.from ? new Date(String(req.query.from)) : null
  const to = req.query.to ? new Date(String(req.query.to)) : null
  if ((req.query.from && Number.isNaN(from?.getTime())) || (req.query.to && Number.isNaN(to?.getTime()))) {
    return res.status(400).json({ error: 'That date range is not valid.' })
  }
  if (from && to) {
    if (to.getTime() - from.getTime() > 100 * 24 * 60 * 60 * 1000) {
      return res.status(400).json({ error: 'That date range is too long.' })
    }
    const entries = await fetchEntries(req.user, {
      from: from.toISOString(),
      to: to.toISOString(),
      limit: 200
    })
    return res.json({ entries, nextCursor: null })
  }
  const rows = await fetchEntries(req.user, { beforeId, limit: limit + 1 })
  const hasMore = rows.length > limit
  const entries = hasMore ? rows.slice(0, limit) : rows
  res.json({ entries, nextCursor: hasMore ? entries[entries.length - 1].id : null })
}))

api.post('/entries', requireUser, withImages, wrap(async (req, res) => {
  if (limited(`entry:${req.user.id}`, 40, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'Too many notes in a short time. Wait a little and try again.' })
  }
  const files = req.files || []
  const sniffed = []
  for (const file of files) {
    const kind = sniffImage(file.buffer)
    if (!kind) {
      return res.status(400).json({ error: 'One of those files is not a photo we can keep. Use a JPG, PNG, GIF, or WebP.' })
    }
    sniffed.push({ buffer: file.buffer, ...kind })
  }
  const body = String(req.body?.body || '').trim()
  if ([...body].length > 8000) return res.status(400).json({ error: 'That note is a bit long. Try splitting it.' })
  if (!body && sniffed.length === 0) return res.status(400).json({ error: 'Write a note or add a photo.' })

  const when = cleanWhen(req.body?.when)
  if (when.error) return res.status(400).json({ error: when.error })

  let replyTo = null
  if (req.body?.replyTo) {
    const parentId = String(req.body.replyTo)
    if (!isUuid(parentId)) return res.status(400).json({ error: 'That note is gone.' })
    const parent = await query(
      'SELECT id FROM entries WHERE id = $1 AND household_id = $2',
      [parentId, req.user.household_id]
    )
    if (!parent.rows[0]) return res.status(400).json({ error: 'That note is gone.' })
    replyTo = parentId
  }

  const entryId = crypto.randomUUID()
  await query(
    `INSERT INTO entries (id, household_id, author_id, body, reply_to, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, now()), COALESCE($6::timestamptz, now()))`,
    [entryId, req.user.household_id, req.user.id, body, replyTo, when.value]
  )
  const written = []
  try {
    for (const file of sniffed) {
      const imageId = crypto.randomUUID()
      const filename = `${imageId}.${file.ext}`
      await fsp.writeFile(path.join(PATHS.uploads, filename), file.buffer)
      written.push(filename)
      await query(
        'INSERT INTO images (id, entry_id, filename, mime) VALUES ($1, $2, $3, $4)',
        [imageId, entryId, filename, file.mime]
      )
    }
  } catch (err) {
    await query('DELETE FROM entries WHERE id = $1', [entryId])
    await Promise.all(written.map((filename) => fsp.unlink(path.join(PATHS.uploads, filename)).catch(() => {})))
    throw err
  }

  notifyPartner(req.user, sniffed.length, body)
  res.status(201).json({ entry: await oneEntry(req.user, entryId) })
}))

api.patch('/entries/:id', requireUser, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'That note is gone.' })
  const existing = await query(
    'SELECT author_id, body FROM entries WHERE id = $1 AND household_id = $2',
    [req.params.id, req.user.household_id]
  )
  const entry = existing.rows[0]
  if (!entry) return res.status(404).json({ error: 'That note is gone.' })
  if (entry.author_id !== req.user.id) return res.status(403).json({ error: 'You can only edit your own notes.' })
  const body = String(req.body?.body || '').trim()
  if ([...body].length > 8000) return res.status(400).json({ error: 'That note is a bit long. Try splitting it.' })
  if (!body) {
    const images = await query('SELECT id FROM images WHERE entry_id = $1', [req.params.id])
    if (!images.rows.length) return res.status(400).json({ error: 'Write a note or keep a photo.' })
  }
  const when = cleanWhen(req.body?.when)
  if (when.error) return res.status(400).json({ error: when.error })
  const bodyChanged = body !== String(entry.body || '').trim()
  if (when.value && bodyChanged) {
    await query('UPDATE entries SET body = $1, created_at = $2, updated_at = now() WHERE id = $3', [body, when.value, req.params.id])
  } else if (when.value) {
    await query('UPDATE entries SET body = $1, created_at = $2, updated_at = $2 WHERE id = $3', [body, when.value, req.params.id])
  } else {
    await query('UPDATE entries SET body = $1, updated_at = now() WHERE id = $2', [body, req.params.id])
  }
  res.json({ entry: await oneEntry(req.user, req.params.id) })
}))

api.get('/days', requireUser, wrap(async (req, res) => {
  const from = new Date(String(req.query.from || ''))
  const to = new Date(String(req.query.to || ''))
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
    return res.status(400).json({ error: 'That month is not valid.' })
  }
  if (to.getTime() - from.getTime() > 70 * 24 * 60 * 60 * 1000) {
    return res.status(400).json({ error: 'That month is too long.' })
  }
  const { rows } = await query(
    `SELECT created_at, author_id
     FROM entries
     WHERE household_id = $1 AND created_at >= $2 AND created_at < $3
     ORDER BY created_at ASC`,
    [req.user.household_id, from.toISOString(), to.toISOString()]
  )
  res.json({
    marks: rows.map((row) => ({ at: iso(row.created_at), authorId: row.author_id }))
  })
}))

api.delete('/entries/:id', requireUser, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'That note is gone.' })
  const existing = await query(
    'SELECT author_id FROM entries WHERE id = $1 AND household_id = $2',
    [req.params.id, req.user.household_id]
  )
  const entry = existing.rows[0]
  if (!entry) return res.status(404).json({ error: 'That note is gone.' })
  if (entry.author_id !== req.user.id) return res.status(403).json({ error: 'You can only delete your own notes.' })
  const images = await query('SELECT filename FROM images WHERE entry_id = $1', [req.params.id])
  await query('DELETE FROM entries WHERE id = $1', [req.params.id])
  await Promise.all(images.rows.map((image) => fsp.unlink(path.join(PATHS.uploads, image.filename)).catch(() => {})))
  res.status(204).end()
}))

api.delete('/entries/:entryId/images/:imageId', requireUser, wrap(async (req, res) => {
  if (!isUuid(req.params.entryId) || !isUuid(req.params.imageId)) {
    return res.status(404).json({ error: 'That photo is gone.' })
  }
  const existing = await query(
    `SELECT e.author_id, e.body, i.filename
     FROM images i
     JOIN entries e ON e.id = i.entry_id
     WHERE i.id = $1 AND e.id = $2 AND e.household_id = $3`,
    [req.params.imageId, req.params.entryId, req.user.household_id]
  )
  const image = existing.rows[0]
  if (!image) return res.status(404).json({ error: 'That photo is gone.' })
  if (image.author_id !== req.user.id) return res.status(403).json({ error: 'You can only change your own notes.' })
  if (!String(image.body || '').trim()) {
    const rest = await query('SELECT id FROM images WHERE entry_id = $1 AND id <> $2', [req.params.entryId, req.params.imageId])
    if (!rest.rows.length) return res.status(400).json({ error: 'A note needs words or a photo.' })
  }
  await query('DELETE FROM images WHERE id = $1', [req.params.imageId])
  await fsp.unlink(path.join(PATHS.uploads, image.filename)).catch(() => {})
  res.json({ entry: await oneEntry(req.user, req.params.entryId) })
}))

api.post('/entries/:id/reactions', requireUser, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'That note is gone.' })
  const emoji = cleanEmoji(req.body?.emoji)
  if (!emoji) return res.status(400).json({ error: 'Pick an emoji.' })
  const existing = await query(
    'SELECT id FROM entries WHERE id = $1 AND household_id = $2',
    [req.params.id, req.user.household_id]
  )
  if (!existing.rows[0]) return res.status(404).json({ error: 'That note is gone.' })
  const mine = await query(
    'SELECT emoji FROM reactions WHERE entry_id = $1 AND user_id = $2 AND emoji = $3',
    [req.params.id, req.user.id, emoji]
  )
  if (mine.rows[0]) {
    await query(
      'DELETE FROM reactions WHERE entry_id = $1 AND user_id = $2 AND emoji = $3',
      [req.params.id, req.user.id, emoji]
    )
  } else {
    const count = await query(
      'SELECT COUNT(*)::int AS n FROM reactions WHERE entry_id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    )
    if (Number(count.rows[0].n) >= 12) {
      return res.status(400).json({ error: 'That is plenty of reactions on one note.' })
    }
    await query(
      'INSERT INTO reactions (entry_id, user_id, emoji) VALUES ($1, $2, $3)',
      [req.params.id, req.user.id, emoji]
    )
  }
  res.json({ entry: await oneEntry(req.user, req.params.id) })
}))

api.get('/push/public-key', requireUser, (req, res) => {
  const key = pushPublicKey()
  if (!key) return res.status(503).json({ error: 'Notifications are not configured on the server yet.' })
  res.json({ publicKey: key })
})

api.post('/push/subscribe', requireUser, wrap(async (req, res) => {
  const endpoint = req.body?.endpoint
  const p256dh = req.body?.keys?.p256dh
  const auth = req.body?.keys?.auth
  if (typeof endpoint !== 'string' || !endpoint.startsWith('https://') || endpoint.length > 2000) {
    return res.status(400).json({ error: 'That notification subscription is not valid.' })
  }
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 300 || auth.length > 300) {
    return res.status(400).json({ error: 'That notification subscription is not valid.' })
  }
  await query(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE
     SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [crypto.randomUUID(), req.user.id, endpoint, p256dh, auth]
  )
  res.status(204).end()
}))

api.delete('/push/subscribe', requireUser, wrap(async (req, res) => {
  const endpoint = String(req.body?.endpoint || '')
  await query('DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [req.user.id, endpoint])
  res.status(204).end()
}))

api.use((req, res) => {
  res.status(404).json({ error: 'Not found.' })
})

app.use('/api', api)

app.get('/media/:id', requireUser, wrap(async (req, res) => {
  if (!isUuid(req.params.id)) return res.status(404).end()
  const { rows } = await query(
    `SELECT i.filename, i.mime
     FROM images i
     JOIN entries e ON e.id = i.entry_id
     WHERE i.id = $1 AND e.household_id = $2`,
    [req.params.id, req.user.household_id]
  )
  const image = rows[0]
  if (!image) return res.status(404).end()
  const root = path.resolve(PATHS.uploads)
  const abs = path.resolve(root, image.filename)
  if (!abs.startsWith(`${root}${path.sep}`) || !fs.existsSync(abs)) return res.status(404).end()
  res.setHeader('Content-Type', image.mime)
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.sendFile(abs)
}))

app.use(express.static(distDir, {
  index: false,
  setHeaders(res, filePath) {
    if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache')
  }
}))

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next()
  if (req.path.startsWith('/api') || req.path.startsWith('/media')) return next()
  if (path.extname(req.path)) return res.status(404).end()
  if (!fs.existsSync(distIndex)) {
    return res.status(404).type('text').send('Ours is starting. During development, open http://localhost:5190')
  }
  res.sendFile(distIndex)
})

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'That request could not be read.' })
  if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'Each photo needs to be under 8 MB.' })
  }
  if (err?.code === 'LIMIT_FILE_COUNT' || err?.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'You can add up to 6 photos.' })
  }
  console.error(err)
  if (res.headersSent) return next(err)
  const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500
  res.status(status).json({ error: status === 500 ? 'Something went wrong on the server.' : err.message })
})

const port = Number(env('PORT') || 3000)
await initDb()
initPush()
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`Ours is listening on ${port}`)
})
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`Port ${port} is already in use.`)
  else console.error(err)
  process.exit(1)
})

async function shutdown() {
  server.close()
  await close()
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
