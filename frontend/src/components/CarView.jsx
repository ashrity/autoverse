import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronRight, Link2, Search } from 'lucide-react'
import MediaPanel from './MediaPanel'
import StatsPanel from './StatsPanel'
import { navigate } from '../lib/router'
import { fetchDimensions } from '../lib/dimensions'
import { engineSummary, formatDrive, hpToKw, powertrainType, trimSubtitle, trimTitle } from '../lib/formatters'

const Select = ({ label, value, onChange, children }) => (
  <label className="flex flex-col gap-1 min-w-0">
    <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">{label}</span>
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="bg-surface-card border border-surface-border rounded-lg px-3 py-2 text-sm font-medium text-white
        focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/40 transition min-w-0"
    >
      {children}
    </select>
  </label>
)

const Badge = ({ children }) => (
  <span className="rounded-full border border-surface-border bg-surface-card px-2.5 py-1 text-xs text-slate-300">{children}</span>
)

export default function CarView({ index, makeIdx, makeData, route, units, onViewed }) {
  const { model, year } = route
  const modelIdx = makeIdx.models.find((m) => m.name === model)
  const trims = makeData.models[model]?.[year] || []
  const trim = trims.find((t) => t.id === route.trimId) || trims[0]

  const [trimFilter, setTrimFilter] = useState('')
  const [copied, setCopied] = useState(false)
  const [dims, setDims] = useState(null)
  const [dimsLoading, setDimsLoading] = useState(false)

  useEffect(() => { setTrimFilter('') }, [model, year])

  // Remember this car for the "recently viewed" list on the home page
  useEffect(() => {
    if (trim) onViewed({ makeId: makeIdx.id, make: makeIdx.name, model, year: Number(year) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [makeIdx.id, model, year])

  useEffect(() => {
    document.title = trim ? `${year} ${makeIdx.name} ${trim.name} — AutoVerse` : 'AutoVerse'
    return () => { document.title = 'AutoVerse — The Automotive Encyclopedia' }
  }, [trim, year, makeIdx.name])

  // Dimensions (NHTSA) for the selected trim
  useEffect(() => {
    if (!trim) return undefined
    let alive = true
    setDims(null); setDimsLoading(true)
    fetchDimensions({ year, make: makeIdx.name, model, trim })
      .then((d) => { if (alive) setDims(d) })
      .catch(() => {})
      .finally(() => { if (alive) setDimsLoading(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trim?.id])

  const car = useMemo(
    () => (trim ? {
      makeId: makeIdx.id, make: makeIdx.name, model, year: Number(year), trim,
      otherTrims: trims.map((t) => t.trim || ''),
    } : null),
    [makeIdx, model, year, trim, trims],
  )

  const shownTrims = useMemo(() => {
    const f = trimFilter.trim().toLowerCase()
    if (!f) return trims
    return trims.filter((t) => `${t.name} ${trimSubtitle(t)}`.toLowerCase().includes(f))
  }, [trims, trimFilter])

  if (!car) return null
  const carName = `${year} ${makeIdx.name} ${trim.name}`
  const go = (next, opts) => navigate({ makeId: makeIdx.id, model, year, ...next }, opts)

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch { /* clipboard unavailable */ }
  }

  return (
    <div className="mx-auto max-w-[1500px] px-4 sm:px-6 py-5">
      {/* ── Breadcrumb + selectors ── */}
      <nav className="text-xs text-slate-500 flex flex-wrap items-center gap-1 mb-3">
        <a href="#/" className="hover:text-white">Home</a> <ChevronRight size={12} />
        <a href={`#/${makeIdx.id}`} className="hover:text-white">{makeIdx.name}</a> <ChevronRight size={12} />
        <span className="text-slate-300">{model}</span>
      </nav>

      <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem] gap-3 mb-5 max-w-3xl">
        <Select label="Make" value={makeIdx.id} onChange={(id) => navigate({ makeId: id })}>
          {index.makes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </Select>
        <Select
          label="Model"
          value={model}
          onChange={(name) => {
            const mo = makeIdx.models.find((m) => m.name === name)
            // keep the current year when the new model was sold that year
            const y = mo.years.includes(Number(year)) ? year : mo.years[0]
            navigate({ makeId: makeIdx.id, model: name, year: y })
          }}
        >
          {makeIdx.models.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
        </Select>
        <div className="col-span-2 sm:col-span-1">
          <Select label="Year" value={year} onChange={(y) => go({ year: y, trimId: undefined })}>
            {modelIdx.years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-6 items-start">
        {/* ── Left: 3D / photos (sticky on desktop) ── */}
        <div className="lg:sticky lg:top-20">
          <MediaPanel car={car} carName={carName} />
        </div>

        {/* ── Right: identity, trims, specs ── */}
        <div className="flex flex-col gap-6 min-w-0">
          <div>
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight tracking-tight">
                <span className="text-slate-500 font-semibold">{year}</span> {makeIdx.name} {trim.name}
              </h1>
              <button
                onClick={copyLink}
                className="shrink-0 flex items-center gap-1.5 rounded-lg border border-surface-border bg-surface-card px-2.5 py-1.5 text-xs text-slate-300 hover:border-accent/60 hover:text-white transition-colors"
              >
                {copied ? <Check size={13} className="text-green-400" /> : <Link2 size={13} />}
                {copied ? 'Copied' : 'Share'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-3">
              {trim.hp && <Badge><b className="text-white">{units === 'metric' ? `${hpToKw(trim.hp)} kW` : `${trim.hp} hp`}</b></Badge>}
              {engineSummary(trim) && <Badge>{engineSummary(trim)}</Badge>}
              {formatDrive(trim.drive) && <Badge>{formatDrive(trim.drive)}</Badge>}
              <Badge>{powertrainType(trim)}</Badge>
              {trim.cls && <Badge>{trim.cls}</Badge>}
            </div>
          </div>

          {/* Trim / variant picker */}
          {trims.length > 1 && (
            <section>
              <div className="flex items-center justify-between gap-3 mb-2">
                <h3 className="section-title">Trims &amp; variants · {trims.length}</h3>
                {trims.length > 8 && (
                  <div className="relative">
                    <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input
                      type="search"
                      value={trimFilter}
                      onChange={(e) => setTrimFilter(e.target.value)}
                      placeholder="Filter trims…"
                      aria-label="Filter trims"
                      className="bg-surface-card border border-surface-border rounded-lg pl-7 pr-2 py-1 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-accent w-40"
                    />
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-surface-border bg-surface-card max-h-56 overflow-y-auto divide-y divide-surface-border/60">
                {shownTrims.length === 0 && <p className="px-3 py-3 text-xs text-slate-500">No trims match.</p>}
                {shownTrims.map((t) => {
                  const selected = t.id === trim.id
                  return (
                    <button
                      key={t.id}
                      onClick={() => go({ trimId: t.id }, { replace: true })}
                      aria-pressed={selected}
                      className={`w-full flex items-center gap-3 px-3 py-2 text-left transition-colors ${
                        selected ? 'bg-accent/15' : 'hover:bg-surface-raised'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${selected ? 'bg-accent' : 'bg-surface-border'}`} />
                      <span className="flex-1 min-w-0">
                        <span className={`block text-sm truncate ${selected ? 'text-white font-semibold' : 'text-slate-200'}`}>{trimTitle(t)}</span>
                        <span className="block text-[11px] text-slate-500 truncate">{trimSubtitle(t)}</span>
                      </span>
                      {t.hp && <span className="text-xs text-slate-400 tabular-nums shrink-0">{t.hp} hp</span>}
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {trim.prelim && (
            <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200/90 leading-relaxed">
              New model year: EPA has not published fuel-economy ratings for this car yet, so only its
              certification data (engine, power, drivetrain) is shown.
            </p>
          )}

          <StatsPanel trim={trim} units={units} dims={dims} dimsLoading={dimsLoading} />

          <p className="text-[11px] text-slate-600 leading-relaxed">
            Specs from U.S. EPA / DOE fueleconomy.gov and EPA test-car data (US-market vehicles); horsepower is matched
            by engine and may not reflect every tune. Dimensions from NHTSA vPIC.
          </p>
        </div>
      </div>
    </div>
  )
}
