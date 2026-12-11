import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, CornerDownLeft } from 'lucide-react'
import { searchCars } from '../lib/data'
import { navigate } from '../lib/router'

/** Type-ahead "make model year" search. Press "/" anywhere to focus it. */
export default function SearchBox({ index, compact = false, autoFocus = false }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef(null)
  const boxRef = useRef(null)

  const results = useMemo(() => searchCars(index, query, compact ? 7 : 8), [index, query, compact])

  useEffect(() => { setActive(0) }, [query])

  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    const onClick = (e) => { if (!boxRef.current?.contains(e.target)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onClick)
    }
  }, [])

  const go = (r) => {
    navigate({ makeId: r.makeId, model: r.model, year: r.year })
    setQuery('')
    setOpen(false)
    inputRef.current?.blur()
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, results.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter' && results[active]) { e.preventDefault(); go(results[active]) }
    else if (e.key === 'Escape') { setOpen(false); inputRef.current?.blur() }
  }

  const showList = open && query.trim().length > 0

  return (
    <div ref={boxRef} className={`relative w-full ${compact ? 'max-w-md' : 'max-w-2xl'}`}>
      <div className="relative">
        <Search size={compact ? 15 : 18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={compact ? 'Search any car…' : 'Try “Porsche 911”, “2019 Civic” or “Model 3”'}
          aria-label="Search cars"
          role="combobox"
          aria-expanded={showList}
          aria-controls="search-results"
          autoComplete="off"
          spellCheck={false}
          className={`w-full bg-surface-card border border-surface-border rounded-xl text-white placeholder:text-slate-600
            focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/25 transition
            ${compact ? 'pl-9 pr-9 py-2 text-sm' : 'pl-11 pr-12 py-4 text-base shadow-xl shadow-black/40'}`}
        />
        <kbd className={`absolute right-3 top-1/2 -translate-y-1/2 hidden sm:block rounded border border-surface-border px-1.5 text-[10px] text-slate-500 ${query ? 'opacity-0' : ''}`}>/</kbd>
      </div>

      {showList && (
        <ul
          id="search-results"
          role="listbox"
          className="absolute left-0 right-0 top-full mt-2 z-50 rounded-xl border border-surface-border bg-surface-card shadow-2xl shadow-black/60 overflow-hidden text-left"
        >
          {results.length === 0 && (
            <li className="px-4 py-3 text-sm text-slate-500">No cars match “{query.trim()}”.</li>
          )}
          {results.map((r, i) => (
            <li key={`${r.makeId}/${r.model}`} role="option" aria-selected={i === active}>
              <button
                onMouseEnter={() => setActive(i)}
                onClick={() => go(r)}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  i === active ? 'bg-accent/15' : 'hover:bg-surface-raised'
                }`}
              >
                <span className="flex-1 min-w-0 truncate text-sm">
                  <span className="text-slate-400">{r.make}</span>{' '}
                  <span className="text-white font-semibold">{r.model}</span>
                </span>
                <span className="text-xs text-slate-500 tabular-nums shrink-0">
                  {r.years.length > 1 ? `${r.years[r.years.length - 1]}–${r.years[0]}` : r.years[0]}
                </span>
                {i === active && <CornerDownLeft size={12} className="text-accent shrink-0" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
