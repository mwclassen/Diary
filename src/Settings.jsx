import { useEffect, useState } from 'react'
import { IconBack } from './icons.jsx'
import { formatCode } from './dates.js'
import { currentPushState, disablePush, enablePush } from './push.js'
import { savedTheme, setTheme } from './theme.js'

function iosDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export default function Settings({ api, me, setMe, onBack, onToast, onSignedOut, installEvent, setInstallEvent }) {
  const [pushState, setPushState] = useState('unknown')
  const [theme, setThemeState] = useState(savedTheme)
  const [standalone, setStandalone] = useState(false)
  const [busy, setBusy] = useState('')

  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)')
    const sync = () => setStandalone(media.matches || window.navigator.standalone === true)
    sync()
    media.addEventListener('change', sync)
    currentPushState().then(setPushState).catch(() => setPushState('unsupported'))
    return () => media.removeEventListener('change', sync)
  }, [])

  async function saveName(event) {
    event.preventDefault()
    setBusy('name')
    try {
      setMe(await api.updateMe({ name: new FormData(event.currentTarget).get('name') }))
      onToast('Name saved')
    } catch (err) {
      onToast(err.message)
    } finally {
      setBusy('')
    }
  }

  async function saveNotebook(event) {
    event.preventDefault()
    setBusy('notebook')
    try {
      setMe(await api.updateHousehold({ name: new FormData(event.currentTarget).get('name') }))
      onToast('Notebook name saved')
    } catch (err) {
      onToast(err.message)
    } finally {
      setBusy('')
    }
  }

  async function savePassword(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy('password')
    try {
      await api.updateMe({
        currentPassword: form.get('current'),
        newPassword: form.get('next')
      })
      event.currentTarget.reset()
      onToast('Password changed')
    } catch (err) {
      onToast(err.message)
    } finally {
      setBusy('')
    }
  }

  async function togglePush() {
    setBusy('push')
    try {
      if (pushState === 'on') {
        await disablePush(api)
        setPushState('off')
        onToast('Notifications off on this device')
      } else {
        await enablePush(api)
        setPushState('on')
        onToast('Notifications on')
      }
    } catch (err) {
      const next = await currentPushState().catch(() => 'off')
      setPushState(next)
      onToast(err.message)
    } finally {
      setBusy('')
    }
  }

  async function install() {
    if (!installEvent) return
    installEvent.prompt()
    const choice = await installEvent.userChoice
    if (choice.outcome === 'accepted') onToast('Installed')
    setInstallEvent(null)
  }

  function chooseTheme(value) {
    setTheme(value)
    setThemeState(value)
  }

  async function signOut() {
    await api.logout()
    onSignedOut()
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

  return (
    <main className="shell settings">
      <header className="topbar">
        <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}><IconBack /></button>
        <p className="mark small">Settings</p>
        <span className="icon-btn" aria-hidden="true" />
      </header>
      <p className="help">Signed in as {me.user.email}</p>

      {me.household.joinCode && (
        <section>
          <h2>Invite</h2>
          <p className="help">Share this with your person. It works once, for one person.</p>
          <button type="button" className="code" onClick={copyCode}>{formatCode(me.household.joinCode)}</button>
        </section>
      )}

      <section>
        <h2>You</h2>
        <form onSubmit={saveName}>
          <label>
            <span>Your name</span>
            <input name="name" defaultValue={me.user.name} maxLength={40} required />
          </label>
          <button className="primary" type="submit" disabled={busy === 'name'}>Save name</button>
        </form>
      </section>

      <section>
        <h2>Notebook</h2>
        <form onSubmit={saveNotebook}>
          <label>
            <span>Notebook name</span>
            <input name="name" defaultValue={me.household.name} maxLength={40} required />
          </label>
          <button className="primary" type="submit" disabled={busy === 'notebook'}>Save name</button>
        </form>
      </section>

      <section>
        <h2>Password</h2>
        <form onSubmit={savePassword}>
          <label>
            <span>Current password</span>
            <input name="current" type="password" autoComplete="current-password" required />
          </label>
          <label>
            <span>New password</span>
            <input name="next" type="password" autoComplete="new-password" minLength={8} required />
          </label>
          <button className="primary" type="submit" disabled={busy === 'password'}>Change password</button>
        </form>
      </section>

      <section>
        <h2>Notifications</h2>
        <p className="help">When the other person shares a note, this device can tell you. The lock screen shows a short preview.</p>
        {iosDevice() && !standalone && (
          <p className="help">On an iPhone, install Ours to the home screen first. Apple only delivers notifications to installed apps.</p>
        )}
        {pushState === 'denied' && <p className="help">Notifications are blocked. You can allow them again in the browser settings for this site.</p>}
        {pushState === 'unsupported' && <p className="help">This browser does not offer notifications.</p>}
        {pushState !== 'denied' && pushState !== 'unsupported' && (
          <button type="button" className="primary" onClick={togglePush} disabled={busy === 'push' || pushState === 'unknown'}>
            {pushState === 'on' ? 'Turn off on this device' : 'Turn on'}
          </button>
        )}
      </section>

      <section>
        <h2>Install</h2>
        {standalone ? (
          <p className="help">Ours is installed on this device.</p>
        ) : installEvent ? (
          <>
            <p className="help">Add Ours to your home screen so it opens like an app.</p>
            <button type="button" className="primary" onClick={install}>Install app</button>
          </>
        ) : iosDevice() ? (
          <p className="help">Tap the Share button in Safari, then Add to Home Screen.</p>
        ) : (
          <p className="help">Open the browser menu and choose Install app, or Add to Home Screen.</p>
        )}
      </section>

      <section>
        <h2>Appearance</h2>
        <div className="segmented" role="group" aria-label="Appearance">
          {[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([value, label]) => (
            <button key={value} type="button" aria-pressed={theme === value} onClick={() => chooseTheme(value)}>{label}</button>
          ))}
        </div>
      </section>

      <section>
        <button type="button" className="ghost wide" onClick={signOut}>Sign out</button>
        <p className="help foot">Notes and photos are stored on your server.</p>
      </section>
    </main>
  )
}
