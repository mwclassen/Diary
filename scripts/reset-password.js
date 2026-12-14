import bcrypt from 'bcryptjs'
import { close, initDb, query } from '../server/db.js'

const [emailRaw, password] = process.argv.slice(2)
const email = String(emailRaw || '').trim().toLowerCase()

if (!email || !password || password.length < 8) {
  console.error('Usage: npm run reset-password -- you@example.com new-password')
  process.exit(1)
}

await initDb()
const found = await query('SELECT id FROM users WHERE email = $1', [email])
if (!found.rows[0]) {
  console.error('No account uses that email.')
  await close()
  process.exit(1)
}
const hash = await bcrypt.hash(password, 10)
await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, found.rows[0].id])
await query('DELETE FROM sessions WHERE user_id = $1', [found.rows[0].id])
console.log('Password updated. They will need to sign in again.')
await close()
