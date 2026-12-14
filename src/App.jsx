import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createApi } from './api.js'
import AuthScreen from './AuthScreen.jsx'
import Journal from './Journal.jsx'
import Settings from './Settings.jsx'

function Boot({ title, children, onRetry }) {
  return (
    <main className="boot">
      <p className="mark">Ours</p>
      {title && <p className="help">{title}</p>}
      {children}
      {onRetry && <button type="button" className="primary" onClick={onRetry}>Try again</button>}
    </main>
  )
}

export default function App() {
  const [phase, setPhase] = useState('loading')
  const [me, setMe] = useState(null)
  const [view, setView] = useState('journal')
  const [toast, setToast] = useState('')
  const [bootError, setBootError] = useState('')
  const [installEvent, setInstallEvent] = useState(null)
  const toastTimer = useRef(0)
  const resetRef = useRef(() => {})

  const showToast = useCallback((message) => {
    setToast(message || '')
    window.clearTimeout(toastTimer.current)
    if (message) toastTimer.current = window.setTimeout(() => setToast(''), 4200)
  }, [])

  resetRef.current = () => {
    setMe(null)
    setPhase('anon')
    setView('journal')
  }

  const api = useMemo(() => createApi(() => resetRef.current()), [])

  const boot = useCallback(async () => {
    setPhase('loading')
    try {
      setMe(await api.me())
      setPhase('ready')
    } catch (err) {
      if (err.status === 401) setPhase('anon')
      else {
        setBootError(err.message)
        setPhase('error')
      }
    }
  }, [api])

  useEffect(() => {
    boot()
  }, [boot])

  useEffect(() => {
    document.title = me?.household?.name || 'Ours'
  }, [me])

  useEffect(() => {
    const onPrompt = (event) => {
      event.preventDefault()
      setInstallEvent(event)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  return (
    <>
      {phase === 'loading' && <Boot />}
      {phase === 'error' && <Boot title={bootError} onRetry={boot} />}
      {phase === 'anon' && <AuthScreen api={api} onReady={(profile) => { setMe(profile); setPhase('ready') }} />}
      {phase === 'ready' && me && (
        <div hidden={view !== 'journal'}>
          <Journal api={api} me={me} setMe={setMe} onOpenSettings={() => setView('settings')} onSignedOut={() => resetRef.current()} onToast={showToast} />
        </div>
      )}
      {phase === 'ready' && me && view === 'settings' && (
        <Settings
          api={api}
          me={me}
          setMe={setMe}
          onBack={() => setView('journal')}
          onToast={showToast}
          onSignedOut={() => resetRef.current()}
          installEvent={installEvent}
          setInstallEvent={setInstallEvent}
        />
      )}
      <div className="toast" role="status" aria-live="polite">{toast}</div>
    </>
  )
}
