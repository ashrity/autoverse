import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Box, Camera, Database, History, X } from 'lucide-react'
import SearchBox from './SearchBox'
import { buildHash } from '../lib/router'
import { fmtNum } from '../lib/formatters'

const FEATURED = [
  ['porsche', '911'], ['ford', 'Mustang'], ['tesla', 'Model 3'], ['toyota', 'GR Supra'],
  ['chevrolet', 'Corvette'], ['bmw', '3 Series'], ['honda', 'Civic'], ['jeep', 'Wrangler'],
  ['nissan', 'GT-R'], ['mazda', 'MX-5'], ['lamborghini', 'Huracan'], ['subaru', 'WRX'],
]

export default function Home({ index, recent, onClearRecent }) {
  const [showAll, setShowAll] = useState(false)

  const makes = useMemo(() => {
    const current = index.makes.filter((m) => m.models.some((mo) => mo.years[0] >= index.yearMax - 2))
    const list = showAll ? index.makes : current
    return list.slice().sort((a, b) => a.name.localeCompare(b.name))
  }, [index, showAll])

  const featured = useMemo(() => FEATURED.map(([makeId, model]) => {
    const make = index.makes.find((m) => m.id === makeId)
    const mo = make?.models.find((x) => x.name === model)
    return mo ? { makeId, make: make.name, model, year: mo.years[0] } : null
  }).filter(Boolean), [index])

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="mx-auto max-w-5xl px-4 sm:px-6 pb-20"
    >
      {/* ── Hero ── */}
      <section className="pt-14 sm:pt-24 pb-10 text-center flex flex-col items-center gap-6">
        <h1 className="font-display text-3xl sm:text-5xl font-bold text-white tracking-wide leading-tight">
          Every car. <span className="text-accent">Every spec.</span>
        </h1>
        <p className="text-slate-400 max-w-xl leading-relaxed">
          {fmtNum(index.trims)} trims from {index.makes.length} makes, model years {index.yearMin}–{index.yearMax}.
          Explore specs, interactive 3D models and photos for the exact car you pick.
        </p>
        <SearchBox index={index} autoFocus />
        <div className="flex flex-wrap justify-center gap-2 text-xs text-slate-400">
          {[[Database, 'EPA spec database'], [Box, 'Interactive 3D models'], [Camera, 'Year-matched photos']].map(([Icon, text]) => (
            <span key={text} className="flex items-center gap-1.5 rounded-full border border-surface-border bg-surface-card px-3 py-1.5">
              <Icon size={12} className="text-accent" /> {text}
            </span>
          ))}
        </div>
      </section>

      {/* ── Recently viewed ── */}
      {recent.length > 0 && (
        <section className="mb-10">
          <div className="flex items-center justify-between mb-3">
            <h2 className="section-title flex items-center gap-1.5"><History size={12} /> Recently viewed</h2>
            <button onClick={onClearRecent} className="text-[11px] text-slate-500 hover:text-white flex items-center gap-1">
              <X size={11} /> Clear
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {recent.map((r) => (
              <a key={`${r.makeId}/${r.model}`} href={buildHash(r)} className="chip">
                <span className="text-slate-500">{r.year}</span> {r.make} <span className="text-white font-semibold">{r.model}</span>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* ── Popular ── */}
      <section className="mb-10">
        <h2 className="section-title mb-3">Popular right now</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {featured.map((f) => (
            <a
              key={`${f.makeId}/${f.model}`}
              href={buildHash(f)}
              className="group rounded-xl border border-surface-border bg-surface-card px-4 py-3 hover:border-accent/60 hover:bg-surface-raised transition-colors"
            >
              <div className="text-[11px] text-slate-500 uppercase tracking-wider">{f.make}</div>
              <div className="text-white font-semibold group-hover:text-accent transition-colors">{f.model}</div>
            </a>
          ))}
        </div>
      </section>

      {/* ── Browse by make ── */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="section-title">Browse by make</h2>
          <button onClick={() => setShowAll((v) => !v)} className="text-[11px] text-accent hover:underline">
            {showAll ? 'Show current makes only' : `Show all ${index.makes.length} makes (incl. discontinued)`}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {makes.map((m) => (
            <a key={m.id} href={buildHash({ makeId: m.id })} className="chip">
              {m.name}
            </a>
          ))}
        </div>
      </section>

      <footer className="mt-16 text-center text-[11px] text-slate-600 leading-relaxed">
        Specs: U.S. EPA / DOE fueleconomy.gov &amp; EPA test-car data (US-market vehicles) · Dimensions: NHTSA vPIC ·
        3D: Sketchfab community models · Photos: Wikimedia Commons.<br />
        Database updated {index.generated}.
      </footer>
    </motion.div>
  )
}
