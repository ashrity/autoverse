import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { buildHash } from '../lib/router'

/** All models of one make, newest first, with a quick filter. */
export default function MakeView({ make }) {
  const [filter, setFilter] = useState('')
  const [onlyCurrent, setOnlyCurrent] = useState(false)
  const newest = useMemo(() => Math.max(...make.models.map((m) => m.years[0])), [make])

  const models = useMemo(() => {
    const f = filter.trim().toLowerCase()
    return make.models
      .filter((m) => (!f || m.name.toLowerCase().includes(f)) && (!onlyCurrent || m.years[0] >= newest - 1))
      .sort((a, b) => b.years[0] - a.years[0] || a.name.localeCompare(b.name))
  }, [make, filter, onlyCurrent, newest])

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8">
      <nav className="text-xs text-slate-500 flex items-center gap-1 mb-4">
        <a href="#/" className="hover:text-white">Home</a> <ChevronRight size={12} /> <span className="text-slate-300">{make.name}</span>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-3xl font-bold text-white tracking-wide">{make.name}</h1>
          <p className="text-slate-500 text-sm mt-1">{make.models.length} models · {make.count.toLocaleString('en-US')} trims</p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
            <input type="checkbox" checked={onlyCurrent} onChange={(e) => setOnlyCurrent(e.target.checked)} className="accent-rose-600" />
            Current models only
          </label>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={`Filter ${make.name} models…`}
            aria-label="Filter models"
            className="bg-surface-card border border-surface-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-accent w-52"
          />
        </div>
      </div>

      {models.length === 0 ? (
        <p className="text-slate-500 text-sm">No models match.</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {models.map((m) => (
            <a
              key={m.name}
              href={buildHash({ makeId: make.id, model: m.name, year: m.years[0] })}
              className="group rounded-xl border border-surface-border bg-surface-card px-4 py-3 hover:border-accent/60 hover:bg-surface-raised transition-colors"
            >
              <div className="text-white font-semibold group-hover:text-accent transition-colors truncate" title={m.name}>{m.name}</div>
              <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {m.years.length > 1 ? `${m.years[m.years.length - 1]}–${m.years[0]}` : m.years[0]}
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
