import { useState } from 'react'

function Field({ label, ...props }) {
  return (
    <label>
      <span>{label}</span>
      <input {...props} />
    </label>
  )
}

export default function AuthScreen({ api, onReady }) {
  const [mode, setMode] = useState('welcome')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function open(next) {
    setError('')
    setMode(next)
  }

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') || '')
    const email = String(form.get('email') || '')
    const password = String(form.get('password') || '')
    const confirm = String(form.get('confirm') || '')
    setError('')
    if (mode !== 'login' && password !== confirm) {
      setError('Those passwords do not match.')
      return
    }
    setBusy(true)
    try {
      const profile = mode === 'login'
        ? await api.login({ email, password })
        : await api.register({
          name,
          email,
          password,
          householdName: mode === 'create' ? String(form.get('household') || '') : undefined,
          joinCode: mode === 'join' ? String(form.get('code') || '') : undefined
        })
      onReady(profile)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'welcome') {
    return (
      <main className="auth">
        <div className="glyph" aria-hidden="true"><span /><span /></div>
        <h1>A notebook for the two of you.</h1>
        <p className="lede">Write a little of the day. Photos, words, and whatever emoji you need. It stays on your server.</p>
        <button type="button" className="primary wide" onClick={() => open('create')}>Start a notebook</button>
        <button type="button" className="ghost wide" onClick={() => open('join')}>I have a code</button>
        <button type="button" className="textish" onClick={() => open('login')}>Sign in</button>
      </main>
    )
  }

  const title = mode === 'login' ? 'Welcome back' : mode === 'create' ? 'Start a notebook' : 'Join with a code'
  return (
    <main className="auth">
      <button type="button" className="textish back" onClick={() => open('welcome')}>Back</button>
      <h1>{title}</h1>
      <form onSubmit={submit}>
        {error && <p className="banner" role="alert">{error}</p>}
        {mode !== 'login' && (
          <Field label="Your name" name="name" autoComplete="name" autoCapitalize="words" required maxLength={40} />
        )}
        <Field label="Email" name="email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" required />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          required
          minLength={mode === 'login' ? undefined : 8}
        />
        {mode !== 'login' && <p className="help tight">At least 8 characters. No email is sent. This is just your sign-in.</p>}
        {mode !== 'login' && (
          <Field label="Confirm password" name="confirm" type="password" autoComplete="new-password" required minLength={8} />
        )}
        {mode === 'create' && (
          <Field label="Notebook name" name="household" autoComplete="off" placeholder="Ours" maxLength={40} />
        )}
        {mode === 'join' && (
          <Field label="Invite code" name="code" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder="ABCD-EFGH" required />
        )}
        <button className="primary wide" type="submit" disabled={busy}>
          {busy ? 'One moment…' : mode === 'login' ? 'Sign in' : mode === 'create' ? 'Create the notebook' : 'Join'}
        </button>
      </form>
    </main>
  )
}
