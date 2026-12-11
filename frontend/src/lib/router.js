import { useEffect, useState } from 'react'

// Hash routes:  #/<makeId>/<model>/<year>/<trimId>
export function parseHash(hash = window.location.hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  const [makeId, model, year, trimId] = parts
  return { makeId: makeId || null, model: model || null, year: year || null, trimId: trimId || null }
}

export function buildHash({ makeId, model, year, trimId }) {
  const parts = [makeId, model, year, trimId].filter((p) => p != null && p !== '')
  return '#/' + parts.map((p) => encodeURIComponent(p)).join('/')
}

export function navigate(route, { replace = false } = {}) {
  const hash = route ? buildHash(route) : '#/'
  if (hash === window.location.hash) return
  if (replace) {
    window.history.replaceState(null, '', hash)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    window.location.hash = hash
  }
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseHash())
  useEffect(() => {
    const onChange = () => setRoute(parseHash())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}
