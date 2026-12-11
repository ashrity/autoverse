// Static car database (built by scripts/build_data.py into public/data/).
const BASE = `${import.meta.env.BASE_URL}data/`

let indexPromise = null
const makeCache = new Map()

async function getJson(path) {
  const res = await fetch(BASE + path)
  if (!res.ok) throw new Error(`Failed to load ${path} (${res.status})`)
  return res.json()
}

/** { generated, source, trims, yearMin, yearMax, makes: [{ id, name, count, models: [{ name, years }] }] } */
export function loadIndex() {
  if (!indexPromise) {
    indexPromise = getJson('index.json').catch((e) => { indexPromise = null; throw e })
  }
  return indexPromise
}

/** { make, models: { [modelName]: { [year]: [trim, ...] } } } */
export function loadMake(id) {
  if (!makeCache.has(id)) {
    const p = getJson(`makes/${id}.json`).catch((e) => { makeCache.delete(id); throw e })
    makeCache.set(id, p)
  }
  return makeCache.get(id)
}

// ── Search ───────────────────────────────────────────────────────────────────
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

let searchRows = null
function rowsFor(index) {
  if (searchRows) return searchRows
  searchRows = []
  for (const make of index.makes) {
    for (const model of make.models) {
      searchRows.push({
        makeId: make.id,
        make: make.name,
        model: model.name,
        years: model.years,
        text: `${make.name} ${model.name}`.toLowerCase(),
        flat: squash(`${make.name}${model.name}`),
        modelFlat: squash(model.name),
        weight: make.count,
      })
    }
  }
  return searchRows
}

/** Type-ahead search over "make model". A 4-digit year in the query pins the year. */
export function searchCars(index, query, limit = 8) {
  let q = query.trim().toLowerCase()
  if (!q) return []
  let year = null
  q = q.replace(/\b(19[89]\d|20[0-4]\d)\b/, (y) => { year = Number(y); return ' ' }).trim()
  const words = q.split(/\s+/).filter(Boolean)
  const flatQ = squash(q)
  const scored = []
  for (const row of rowsFor(index)) {
    if (year && !row.years.includes(year)) continue
    let score = 0
    if (words.length === 0) score = 1
    else if (words.every((w) => row.text.includes(w) || row.flat.includes(squash(w)))) {
      score = 10
      if (row.modelFlat === flatQ || row.flat === flatQ) score += 30
      else if (row.modelFlat.startsWith(flatQ) || row.flat.startsWith(flatQ)) score += 15
      if (row.text.startsWith(words[0])) score += 5
    } else if (flatQ.length >= 3 && row.flat.includes(flatQ)) score = 6
    if (!score) continue
    score += Math.min(row.weight, 3000) / 1000 + (row.years[0] - 1980) / 20
    scored.push({ ...row, year: year ?? row.years[0], score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit)
}
