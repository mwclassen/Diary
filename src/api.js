export function createApi(onUnauthorized) {
  async function request(path, { method = 'GET', body, form } = {}) {
    const headers = { 'X-Ours': '1' }
    const options = { method, headers, credentials: 'same-origin' }
    if (form) {
      options.body = form
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
      options.body = JSON.stringify(body)
    }
    let response
    try {
      response = await fetch(path, options)
    } catch {
      const error = new Error('You appear to be offline.')
      error.offline = true
      throw error
    }
    const type = response.headers.get('content-type') || ''
    const data = type.includes('application/json') ? await response.json() : null
    if (response.status === 401 && !path.startsWith('/api/auth/')) onUnauthorized()
    if (!response.ok) {
      const error = new Error(data?.error || 'Something went wrong.')
      error.status = response.status
      throw error
    }
    return data
  }

  return {
    me: () => request('/api/me'),
    login: (body) => request('/api/auth/login', { method: 'POST', body }),
    register: (body) => request('/api/auth/register', { method: 'POST', body }),
    logout: () => request('/api/auth/logout', { method: 'POST', body: {} }),
    updateMe: (body) => request('/api/me', { method: 'PATCH', body }),
    updateHousehold: (body) => request('/api/household', { method: 'PATCH', body }),
    entries: (cursor) => request(`/api/entries${cursor ? `?before=${encodeURIComponent(cursor)}` : ''}`),
    entriesBetween: (from, to) => request(`/api/entries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    days: (from, to) => request(`/api/days?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    createEntry: (form) => request('/api/entries', { method: 'POST', form }),
    updateEntry: (id, payload) => request(`/api/entries/${id}`, { method: 'PATCH', body: payload }),
    deleteEntry: (id) => request(`/api/entries/${id}`, { method: 'DELETE' }),
    deleteImage: (entryId, imageId) => request(`/api/entries/${entryId}/images/${imageId}`, { method: 'DELETE' }),
    react: (id, emoji) => request(`/api/entries/${id}/reactions`, { method: 'POST', body: { emoji } }),
    pushKey: () => request('/api/push/public-key'),
    subscribePush: (subscription) => request('/api/push/subscribe', { method: 'POST', body: subscription }),
    unsubscribePush: (endpoint) => request('/api/push/subscribe', { method: 'DELETE', body: { endpoint } })
  }
}
