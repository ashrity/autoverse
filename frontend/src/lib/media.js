// Free, key-less media lookups done straight from the browser:
//   * Sketchfab – interactive, embeddable community 3D models
//   * Wikimedia Commons / Wikipedia – freely licensed photos
// Both are searched for the specific year / model / trim and ranked so the
// closest match comes first.

const SKETCHFAB = 'https://api.sketchfab.com/v3/search'
const COMMONS = 'https://commons.wikimedia.org/w/api.php'
const WIKIPEDIA = 'https://en.wikipedia.org/w/api.php'

const squash = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const toks = (s) => (s || '').toLowerCase().match(/[a-z0-9]+/g) || []
const stripHtml = (s) => (s || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim()

const GENERIC_TRIM = new Set([
  '2wd', '4wd', 'awd', 'fwd', 'rwd', 'ffv', 'pickup', 'the', 'and', 'with', 'in', 'inch',
  'wheels', 'wheel', 'tires', 'package', 'series', 'class', 'door', '2dr', '4dr', 'cab',
])

/** Words that identify the trim: "Carrera 4S Cabriolet" -> [carrera, 4s, cabriolet] */
function trimTokens(car) {
  const modelToks = new Set(toks(car.model))
  return toks(car.trim.trim || '').filter((w) => !GENERIC_TRIM.has(w) && !modelToks.has(w) && !/^\d{2}in$/.test(w))
}

/**
 * Words that name *other* trims of the same model and year. A "GT3 RS" model is
 * a poor stand-in for a base Carrera, so titles containing them are ranked down.
 */
function otherTrimTokens(car, tTokens) {
  const mine = new Set([...tTokens, ...toks(car.model), ...toks(car.make)])
  const out = new Set()
  for (const name of car.otherTrims || []) {
    for (const w of toks(name)) {
      if (w.length >= 2 && !mine.has(w) && !GENERIC_TRIM.has(w) && !/^\d{2}in$/.test(w)) out.add(w)
    }
  }
  return out
}
const countHits = (titleToks, set) => { let n = 0; for (const w of titleToks) if (set.has(w)) n += 1; return n }

/** Does a title refer to this model (or, failing that, to this exact trim)? */
function titleMatch(title, car, tTokens) {
  const flat = squash(title)
  const makeHit = flat.includes(squash(car.make.split(' ')[0]))
  const modelHit = car.model.split('/').some((alt) => {
    const a = squash(alt)
    if (!a) return false
    if (a.length <= 2) return new RegExp(`(^|[^a-z0-9])${a}([^a-z0-9]|$)`, 'i').test(title) && makeHit
    return flat.includes(a)
  })
  // e.g. BMW "3 Series" trims are named "M340i": accept make + a distinctive trim token
  const badge = tTokens.filter((w) => w.length >= 3 && /\d/.test(w) && /[a-z]/.test(w))
  const trimHit = makeHit && badge.some((w) => flat.includes(w))
  return { ok: modelHit || trimHit, makeHit, modelHit }
}

function yearScore(title, year) {
  // A leading year ("2021 Ford F150 ...") is the model year; years elsewhere in
  // a title are often just the date the photo was taken.
  const lead = title.match(/^\s*(19[5-9]\d|20[0-4]\d)\b/)
  const years = lead ? [Number(lead[1])] : (title.match(/\b(19[5-9]\d|20[0-4]\d)\b/g) || []).map(Number)
  if (!years.length) return 0
  const diff = Math.min(...years.map((y) => Math.abs(y - year)))
  if (diff === 0) return 5
  if (diff <= 2) return 3
  if (diff <= 5) return 0
  return -4
}

/** Remember results per car so flipping between trims/tabs never re-queries. */
function cached(store, key, load) {
  if (!store.has(key)) {
    const p = load().catch((e) => { store.delete(key); throw e })
    store.set(key, p)
  }
  return store.get(key)
}
const modelCache = new Map()
const photoCache = new Map()

async function getJson(url, params) {
  const res = await fetch(`${url}?${new URLSearchParams(params)}`)
  if (!res.ok) throw new Error(`${url} -> ${res.status}`)
  return res.json()
}

// ── 3D models (Sketchfab) ────────────────────────────────────────────────────
const BAD_3D = /\b(wheel|rim|rims|engine|interior|logo|badge|key|seat|steering|tire|tyre|crash|wreck|destroyed|wrecked|lego|toy|keychain|cartoon|chibi)\b/i

export function fetch3DModels(car) {
  const tTokens = trimTokens(car)
  const key = `${car.make}|${car.model}|${car.year}|${tTokens.join(' ')}`
  return cached(modelCache, key, () => search3D(car, tTokens))
}

async function search3D(car, tTokens) {
  const model = car.model.replace('/', ' ')
  const queries = [...new Set([
    `${car.year} ${car.make} ${model} ${tTokens.slice(0, 2).join(' ')}`.trim(),
    `${car.make} ${model}`,
  ])]
  const others = otherTrimTokens(car, tTokens)

  const batches = await Promise.all(queries.map((q) =>
    getJson(SKETCHFAB, { type: 'models', q, categories: 'cars-vehicles', count: '24' })
      .then((d) => d.results || [])
      .catch(() => [])))

  const seen = new Set()
  const out = []
  for (const r of batches.flat()) {
    if (seen.has(r.uid) || r.isAgeRestricted) continue
    seen.add(r.uid)
    const name = r.name || ''
    const m = titleMatch(name, car, tTokens)
    if (!m.ok || BAD_3D.test(name)) continue

    const nameToks = new Set(toks(name))
    const trimHits = tTokens.filter((w) => nameToks.has(w)).length
    let score = (m.modelHit ? 3 : 1) + (m.makeHit ? 1 : 0)
    score += yearScore(name, car.year)
    score += trimHits * 2
    score -= Math.min(countHits(nameToks, others), 3) * 1.5
    score += Math.min(Math.log10((r.likeCount || 0) + 1), 3)
    if (/low[- ]?poly/i.test(name)) score -= 1.5

    const thumbs = (r.thumbnails?.images || []).slice().sort((a, b) => a.width - b.width)
    out.push({
      uid: r.uid,
      name,
      author: r.user?.displayName || r.user?.username || 'Unknown',
      authorUrl: r.user?.profileUrl,
      license: r.license?.label || null,
      url: r.viewerUrl,
      embedUrl: r.embedUrl || `https://sketchfab.com/models/${r.uid}/embed`,
      thumb: (thumbs.find((t) => t.width >= 200) || thumbs[thumbs.length - 1])?.url,
      poster: (thumbs.find((t) => t.width >= 700) || thumbs[thumbs.length - 1])?.url,
      exactYear: yearScore(name, car.year) === 5,
      trimHits,
      score,
    })
  }
  out.sort((a, b) => b.score - a.score)
  return out.slice(0, 8)
}

// ── Photos (Wikimedia Commons, then Wikipedia) ───────────────────────────────
const BAD_PHOTO = /\b(interior|dashboard|cockpit|engine|motor bay|logo|badge|emblem|wheel|rim|seat|steering|detail|taillight|headlight|brochure|advert|drawing|diagram|sketch|model car|toy|keys?)\b/i
const OK_MIME = new Set(['image/jpeg', 'image/png', 'image/webp'])

async function commonsSearch(query) {
  const d = await getJson(COMMONS, {
    action: 'query', format: 'json', origin: '*',
    generator: 'search', gsrsearch: query, gsrnamespace: '6', gsrlimit: '30',
    prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '1280',
    iiextmetadatafilter: 'Artist|LicenseShortName',
  }).catch(() => null)
  return Object.values(d?.query?.pages || {})
}

async function wikipediaLeadImage(car) {
  const d = await getJson(WIKIPEDIA, {
    action: 'query', format: 'json', origin: '*',
    generator: 'search', gsrsearch: `${car.make} ${car.model.replace('/', ' ')} automobile`, gsrlimit: '3',
    prop: 'pageimages|info', piprop: 'original', inprop: 'url',
  }).catch(() => null)
  const pages = Object.values(d?.query?.pages || {}).sort((a, b) => a.index - b.index)
  for (const p of pages) {
    if (!p.original?.source) continue
    if (!titleMatch(p.title, car, []).ok) continue
    return {
      url: p.original.source, fullUrl: p.original.source,
      title: p.title, source: 'Wikipedia', sourceUrl: p.fullurl,
      width: p.original.width, height: p.original.height,
    }
  }
  return null
}

export function fetchPhotos(car) {
  const tTokens = trimTokens(car)
  const key = `${car.make}|${car.model}|${car.year}|${tTokens.join(' ')}`
  return cached(photoCache, key, () => searchPhotos(car, tTokens))
}

async function searchPhotos(car, tTokens) {
  const model = car.model.replace('/', ' ')
  const trimText = tTokens.slice(0, 3).join(' ')
  // Most specific first. Queries run one at a time and stop as soon as there
  // are enough good photos, to stay well inside Wikimedia's rate limits.
  const queries = [...new Set([
    `${car.year} ${car.make} ${model} ${trimText}`.trim(),
    `${car.year} ${car.make} ${model}`,
    `${car.make} ${model}`,
  ])]

  const others = otherTrimTokens(car, tTokens)
  const seen = new Set()
  const out = []
  for (let qi = 0; qi < queries.length; qi += 1) {
    const pages = await commonsSearch(queries[qi])
    for (const p of pages) {
      const ii = p.imageinfo?.[0]
      if (!ii || seen.has(p.title) || !OK_MIME.has(ii.mime)) continue
      seen.add(p.title)
      const title = p.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '')
      const w = ii.thumbwidth || ii.width
      const h = ii.thumbheight || ii.height
      if (w < 500 || h < 280 || w / h < 1 || w / h > 2.6) continue
      if (BAD_PHOTO.test(title)) continue
      const m = titleMatch(title, car, tTokens)
      if (!m.ok) continue

      const titleToks = new Set(toks(title))
      const trimHits = tTokens.filter((x) => titleToks.has(x)).length
      const ys = yearScore(title, car.year)
      let score = (m.modelHit ? 3 : 1) + (m.makeHit ? 1 : 0)
      score += ys
      score += trimHits * 2
      score -= Math.min(countHits(titleToks, others), 3) * 1.5
      score += (queries.length - qi) * 0.3            // more specific query first
      score -= (p.index || 0) * 0.02                  // keep the search engine's order as tiebreak
      if (/\b(front|side|rear)\b/i.test(title)) score += 0.3

      out.push({
        url: ii.thumburl || ii.url,
        fullUrl: ii.url,
        title,
        source: 'Wikimedia Commons',
        sourceUrl: ii.descriptionurl,
        artist: stripHtml(ii.extmetadata?.Artist?.value).slice(0, 60) || null,
        license: ii.extmetadata?.LicenseShortName?.value || null,
        exactYear: ys === 5,
        trimHits,
        score,
      })
    }
    if (out.filter((img) => img.score >= 4).length >= 6) break
  }
  out.sort((a, b) => b.score - a.score)

  // Avoid ten near-identical shots from one photo series
  const picked = []
  const perPrefix = new Map()
  for (const img of out) {
    const prefix = img.title.slice(0, 22)
    const count = perPrefix.get(prefix) || 0
    if (count >= 2) continue
    perPrefix.set(prefix, count + 1)
    picked.push(img)
    if (picked.length >= 10) break
  }

  if (picked.length < 2) {
    const lead = await wikipediaLeadImage(car)
    if (lead && !picked.some((p) => p.fullUrl === lead.fullUrl)) picked.push(lead)
  }
  return picked
}
