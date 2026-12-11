// Exterior dimensions & curb weight from NHTSA's vPIC "Canadian Vehicle
// Specifications" endpoint (free, no key, CORS-enabled). Best effort: the
// entry whose model name best matches the selected trim is used.
const API = 'https://vpic.nhtsa.dot.gov/api/vehicles/GetCanadianVehicleSpecifications/'

const cache = new Map()
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const toks = (s) => s.toLowerCase().match(/[a-z0-9]+/g) || []

async function specsFor(year, make) {
  const key = `${year}|${make}`
  if (!cache.has(key)) {
    const p = fetch(`${API}?${new URLSearchParams({ year, make, model: '', units: '', format: 'json' })}`)
      .then((r) => (r.ok ? r.json() : { Results: [] }))
      .then((d) => (d.Results || []).map((r) => Object.fromEntries(r.Specs.map((s) => [s.Name, s.Value]))))
      .catch(() => { cache.delete(key); return [] })
    cache.set(key, p)
  }
  return cache.get(key)
}

const n = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : null }

export async function fetchDimensions({ year, make, model, trim }) {
  const rows = await specsFor(year, make)
  if (!rows.length) return null

  const alts = model.split('/').map(squash).filter(Boolean)
  const wanted = new Set(toks(`${trim.name} ${trim.drive || ''}`))
  if (/all-wheel|4-wheel/i.test(trim.drive || '')) ['awd', '4wd', '4x4', 'xdrive', '4matic', 'quattro'].forEach((w) => wanted.add(w))

  let best = null
  for (const row of rows) {
    const name = row.Model || ''
    const flat = squash(name)
    if (!alts.some((a) => flat.startsWith(a) || (a.length >= 3 && flat.includes(a)))) continue
    const score = toks(name).filter((w) => wanted.has(w)).length
    if (!best || score > best.score) best = { row, score }
  }
  if (!best) return null
  const r = best.row
  const out = {
    matched: r.Model,
    lengthCm: n(r.OL), widthCm: n(r.OW), heightCm: n(r.OH), wheelbaseCm: n(r.WB),
    curbKg: n(r.CW), weightDist: r.WD && r.WD !== '0/0' ? r.WD : null,
  }
  return out.lengthCm || out.curbKg ? out : null
}
