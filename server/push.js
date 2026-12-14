import fs from 'fs'
import path from 'path'
import webpushImport from 'web-push'
import { env } from './env.js'
import { PATHS, query } from './db.js'

const webpush = webpushImport.generateVAPIDKeys ? webpushImport : webpushImport.default

let ready = false
let publicKey = ''

export function pushPublicKey() {
  return publicKey
}

function readSaved() {
  const file = path.join(PATHS.data, 'vapid.json')
  if (!fs.existsSync(file)) return null
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

export function initPush() {
  publicKey = env('VAPID_PUBLIC_KEY')
  let privateKey = env('VAPID_PRIVATE_KEY')
  if (!publicKey || !privateKey) {
    const saved = readSaved()
    if (saved?.publicKey && saved?.privateKey) {
      publicKey = saved.publicKey
      privateKey = saved.privateKey
    } else {
      const keys = webpush.generateVAPIDKeys()
      publicKey = keys.publicKey
      privateKey = keys.privateKey
      fs.writeFileSync(path.join(PATHS.data, 'vapid.json'), JSON.stringify(keys, null, 2))
      console.log('Generated push keys in data/vapid.json. Set them in .env before you rebuild the server.')
    }
  }
  const subject = env('VAPID_SUBJECT') || 'mailto:ours@localhost'
  webpush.setVapidDetails(subject, publicKey, privateKey)
  ready = true
  console.log('Push notifications are ready.')
}

function preview(body, imageCount) {
  const text = String(body || '').replace(/\s+/g, ' ').trim()
  if (text) return text.length > 140 ? `${text.slice(0, 139)}…` : text
  if (imageCount === 1) return 'Sent a photo'
  if (imageCount > 1) return `Sent ${imageCount} photos`
  return 'Shared a note'
}

export function notifyPartner(author, imageCount, body) {
  if (!ready) return
  send(author, imageCount, body).catch((err) => {
    console.error('Push failed', err.message)
  })
}

async function send(author, imageCount, body) {
  const { rows } = await query(
    `SELECT id, endpoint, p256dh, auth
     FROM push_subscriptions
     WHERE user_id IN (
       SELECT id FROM users WHERE household_id = $1 AND id <> $2
     )`,
    [author.household_id, author.id]
  )
  const payload = JSON.stringify({
    title: author.name,
    body: preview(body, imageCount),
    url: '/'
  })
  await Promise.all(rows.map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { TTL: 60 * 60 * 24, urgency: 'normal' }
      )
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        await query('DELETE FROM push_subscriptions WHERE id = $1', [sub.id])
      } else {
        console.error('Push failed', err.statusCode || err.message)
      }
    }
  }))
}
