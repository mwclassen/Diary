function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const output = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i)
  return output
}

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export async function currentPushState() {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()
  return subscription ? 'on' : 'off'
}

export async function enablePush(api) {
  if (!pushSupported()) throw new Error('This browser does not offer notifications.')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications are blocked in the browser settings.'
      : 'Notifications were not allowed.')
  }
  const registration = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Still setting up notifications. Try again in a moment.')), 8000)
    })
  ])
  const { publicKey } = await api.pushKey()
  let subscription = await registration.pushManager.getSubscription()
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      })
    } catch (err) {
      if (/push service not available/i.test(err?.message || '')) {
        throw new Error('This browser cannot deliver notifications. Chrome, Edge, or the installed app on your phone can.')
      }
      throw err
    }
  }
  await api.subscribePush(subscription.toJSON())
}

export async function disablePush(api) {
  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()
  if (!subscription) return
  await api.unsubscribePush(subscription.endpoint)
  await subscription.unsubscribe()
}
