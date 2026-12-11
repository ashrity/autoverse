import { useCallback, useEffect, useState } from 'react'

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

/** useState persisted to localStorage (silently in-memory if storage is blocked). */
export function useStored(key, fallback) {
  const [value, setValue] = useState(() => read(key, fallback))
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* ignore */ }
  }, [key, value])
  return [value, setValue]
}

const RECENT_KEY = 'autoverse.recent'

export function useRecent(max = 8) {
  const [recent, setRecent] = useStored(RECENT_KEY, [])
  const add = useCallback((entry) => {
    setRecent((list) => {
      const same = (e) => e.makeId === entry.makeId && e.model === entry.model
      return [entry, ...list.filter((e) => !same(e))].slice(0, max)
    })
  }, [max, setRecent])
  const clear = useCallback(() => setRecent([]), [setRecent])
  return { recent, add, clear }
}
