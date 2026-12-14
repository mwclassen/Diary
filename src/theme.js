export function savedTheme() {
  const value = localStorage.getItem('ours-theme')
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function applyTheme(preference = savedTheme()) {
  const dark = preference === 'dark' || (
    preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches
  )
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1c1418' : '#f7eef1')
}

export function setTheme(preference) {
  localStorage.setItem('ours-theme', preference)
  applyTheme(preference)
}

export function watchTheme() {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const onChange = () => {
    if (savedTheme() === 'system') applyTheme('system')
  }
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}
