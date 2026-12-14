import fs from 'fs'
import path from 'path'
import { loadEnv, env } from './env.js'

loadEnv()

export const PATHS = {
  uploads: path.resolve(env('UPLOADS_DIR') || path.join(process.cwd(), 'uploads')),
  data: path.resolve(env('DATA_DIR') || path.join(process.cwd(), 'data'))
}

let pool = null
let pglite = null
let chain = Promise.resolve()

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS households (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    join_code TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
  `CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY,
    household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS entries_feed ON entries (household_id, created_at DESC, id DESC)`,
  `ALTER TABLE entries ADD COLUMN IF NOT EXISTS reply_to TEXT REFERENCES entries(id) ON DELETE SET NULL`,
  `CREATE INDEX IF NOT EXISTS entries_reply ON entries (reply_to)`,
  `CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS reactions (
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (entry_id, user_id, emoji)
  )`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`
]

function shape(result) {
  return {
    rows: result.rows || [],
    rowCount: result.rowCount ?? result.affectedRows ?? 0
  }
}

function enqueue(fn) {
  const run = chain.then(fn, fn)
  chain = run.then(() => {}, () => {})
  return run
}

export async function query(text, params = []) {
  if (pool) return shape(await pool.query(text, params))
  return enqueue(async () => shape(await pglite.query(text, params)))
}

// Use the q argument inside a transaction. Calling query() from inside one
// deadlocks the file database, and on Postgres it would leave the transaction.
export async function transaction(fn) {
  if (pool) {
    const client = await pool.connect()
    const q = (text, params = []) => client.query(text, params).then(shape)
    try {
      await client.query('BEGIN')
      const result = await fn(q)
      await client.query('COMMIT')
      return result
    } catch (err) {
      try { await client.query('ROLLBACK') } catch { /* already aborted */ }
      throw err
    } finally {
      client.release()
    }
  }

  return enqueue(async () => {
    const q = (text, params = []) => pglite.query(text, params).then(shape)
    await pglite.query('BEGIN')
    try {
      const result = await fn(q)
      await pglite.query('COMMIT')
      return result
    } catch (err) {
      try { await pglite.query('ROLLBACK') } catch { /* already aborted */ }
      throw err
    }
  })
}

async function migrate() {
  for (const sql of STATEMENTS) await query(sql)
  await query('DELETE FROM sessions WHERE expires_at < now()')
}

export async function initDb() {
  fs.mkdirSync(PATHS.uploads, { recursive: true })
  fs.mkdirSync(PATHS.data, { recursive: true })

  const databaseUrl = env('DATABASE_URL')
  if (databaseUrl) {
    const pg = (await import('pg')).default
    const needsSsl = /sslmode=require/.test(databaseUrl) || env('PGSSL') === 'true'
    pool = new pg.Pool({
      connectionString: databaseUrl,
      max: 10,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined
    })
    try {
      await pool.query('SELECT 1')
    } catch (err) {
      console.error('Could not connect to Postgres. Check DATABASE_URL.')
      console.error(err.message)
      process.exit(1)
    }
    console.log('Connected to Postgres.')
  } else {
    let PGlite
    try {
      const mod = await import('@electric-sql/pglite')
      PGlite = mod.PGlite
    } catch {
      console.error('No DATABASE_URL is set, and the local database package is not installed.')
      console.error('Run npm install, or point DATABASE_URL at Postgres.')
      process.exit(1)
    }
    const dataDir = path.join(PATHS.data, 'pglite')
    pglite = new PGlite(dataDir)
    if (pglite.waitReady) await pglite.waitReady
    console.log('Using a local file database in data/pglite.')
    console.log('On the VPS, set DATABASE_URL so notes live in Postgres.')
  }

  await migrate()
}

export async function close() {
  if (pool) await pool.end()
  if (pglite?.close) await pglite.close()
  pool = null
  pglite = null
}
