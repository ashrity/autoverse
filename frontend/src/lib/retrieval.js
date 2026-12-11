// Retrieval for the AI assistant (the "R" in RAG).
//
// Turns a free-form question ("can you show me details for a 2025 Ford Mustang
// Dark Horse") into the matching records from the static car database, and
// formats them as the context the model answers from. Everything runs in the
// browser against the same JSON the rest of the site uses.
import { loadMake } from './data'
import { buildHash } from './router'
import { engineSummary, formatDrive, isElectric, parseTransmission, powertrainType } from './formatters'

const squash = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const toks = (s) => (s || '').toLowerCase().match(/[a-z0-9]+/g) || []

const MAKE_ALIASES = {
  chevy: 'chevrolet', vw: 'volkswagen', mercedes: 'mercedes-benz', benz: 'mercedes-benz', merc: 'mercedes-benz',
  landrover: 'land-rover', rangerover: 'land-rover', rolls: 'rolls-royce', alfa: 'alfa-romeo', aston: 'aston-martin',
  mclaren: 'mclaren-automotive', lambo: 'lamborghini', caddy: 'cadillac', beemer: 'bmw', bimmer: 'bmw', ineos: 'ineos-automotive',
}

// Model names that are also everyday words: only matched when the make is named too.
const AMBIGUOUS_MODELS = new Set([
  'fit', 'soul', 'note', 'cube', 'edge', 'focus', 'escape', 'spark', 'sonic', 'element', 'journey', 'liberty',
  'compass', 'pilot', 'rogue', 'bolt', 'coupe', 'sedan', 'wagon', 'truck', 'electric', 'hybrid', 'sport', 'limited',
  'classic', 'custom', 'special', 'base', 'premier', 'cabriolet', 'convertible', 'van', 'series', 'model', 'cars',
  'range', 'power', 'speed', 'best', 'show', 'details', 'compare', 'more', 'most', 'fast', 'fastest',
])

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'at', 'is', 'are', 'was', 'be', 'it', 'its', 'me', 'my',
  'i', 'you', 'can', 'could', 'would', 'please', 'show', 'tell', 'give', 'see', 'find', 'get', 'open', 'view', 'about',
  'details', 'detail', 'info', 'information', 'specs', 'spec', 'what', 'whats', 'which', 'how', 'much', 'many', 'does',
  'do', 'did', 'make', 'makes', 'made', 'one', 'ones', 'have', 'has', 'with', 'vs', 'versus', 'compare', 'compared', 'than', 'between', 'car', 'cars', 'model',
  'year', 'trim', 'new', 'this', 'that', 'there', 'any', 'all', 'up', 'pull', 'look', 'like', 'want', 'need', 'hp',
  'horsepower', 'mpg', 'engine', 'fuel', 'economy', 'power', 'fast', 'faster', 'fastest', 'more', 'most', 'best',
])

/** Every run of 1-4 consecutive tokens, squashed together ("f 150" -> "f150"). */
function ngrams(tokens) {
  const set = new Set()
  for (let i = 0; i < tokens.length; i += 1) {
    let s = ''
    for (let n = 0; n < 4 && i + n < tokens.length; n += 1) {
      s += tokens[i + n]
      set.add(s)
    }
    // plurals: "teslas", "corvettes"
    if (tokens[i].length > 3 && tokens[i].endsWith('s')) set.add(tokens[i].slice(0, -1))
  }
  return set
}

const yearsIn = (text) => [...new Set((text.match(/\b(19[89]\d|20[0-4]\d)\b/g) || []).map(Number))]

/** Which makes and models does this text name? */
function findCandidates(index, text) {
  const tokens = toks(text)
  const grams = ngrams(tokens)
  const years = yearsIn(text)

  const makes = []
  const models = []
  for (const make of index.makes) {
    const flat = squash(make.name)
    const makeHit = grams.has(flat)
      || grams.has(squash(make.name.split(' ')[0])) && flat.length > 3 && make.count > 20
      || tokens.some((t) => MAKE_ALIASES[t] === make.id)
    if (makeHit) makes.push(make)

    for (const model of make.models) {
      let best = 0
      for (const alt of model.name.split('/')) {
        const a = squash(alt)
        if (!a || !grams.has(a)) continue
        const weak = a.length < 4 || /^\d+$/.test(a) || AMBIGUOUS_MODELS.has(a)
        if (weak && !makeHit) continue
        best = Math.max(best, a.length)
      }
      if (!best) continue
      let score = best + (makeHit ? 12 : 0)
      if (years.some((y) => model.years.includes(y))) score += 5
      score += Math.max(0, model.years[0] - 2000) / 10 + Math.min(make.count, 2000) / 2000
      models.push({ make, model, score, makeHit })
    }
  }
  models.sort((a, b) => b.score - a.score)
  // "Ford Mustang" should not also pull in the Saleen and Roush Mustangs.
  const named = models.some((m) => m.makeHit) ? models.filter((m) => m.makeHit) : models
  return { makes, models: named.slice(0, 4), years, tokens }
}

/** The requested years and their neighbours, closest first; newest two when no year was asked for. */
function pickYears(available, wanted) {
  if (!wanted.length) return available.slice(0, 2)
  const out = new Set()
  for (const y of wanted) {
    available
      .filter((v) => Math.abs(v - y) <= 1)
      .sort((p, q) => Math.abs(p - y) - Math.abs(q - y) || q - p)
      .forEach((v) => out.add(v))
    if (!available.some((v) => Math.abs(v - y) <= 1)) {
      // nothing nearby: offer the closest years that do exist
      available.slice().sort((p, q) => Math.abs(p - y) - Math.abs(q - y)).slice(0, 2).forEach((v) => out.add(v))
    }
  }
  return [...out]
}

function describeTrim(make, modelName, year, t) {
  const parts = [`${year} ${make.name} ${t.name}`, `link=${buildHash({ makeId: make.id, model: modelName, year, trimId: t.id })}`]
  if (t.hp) parts.push(`${t.hp} hp`)
  const eng = engineSummary(t)
  if (eng) parts.push(eng)
  if (t.motor) parts.push(`motor/battery: ${t.motor}`)
  const trans = parseTransmission(t.trans)
  if (trans) parts.push(trans.label)
  if (t.drive) parts.push(formatDrive(t.drive))
  parts.push(`${powertrainType(t)}${t.fuel && !isElectric(t) ? ` (${t.fuel})` : ''}`)
  if (t.comb) parts.push(`${isElectric(t) ? 'MPGe' : 'MPG'} ${t.city}/${t.hwy}/${t.comb} city/hwy/combined`)
  if (t.range) parts.push(`${isElectric(t) ? 'range' : 'electric range'} ${t.range} mi`)
  if (t.co2) parts.push(`CO2 ${t.co2} g/mi`)
  if (t.fuelCost) parts.push(`annual fuel cost $${t.fuelCost}`)
  if (t.cls) parts.push(`class: ${t.cls}`)
  if (t.guzzler) parts.push('gas guzzler tax')
  if (t.prelim) parts.push('prelim (no EPA fuel economy published yet)')
  return `- ${parts.join(' | ')}`
}

const MAX_TRIMS = 70

/**
 * @param index     the database index (loadIndex())
 * @param texts     the visitor's messages, newest first; older ones are only
 *                  consulted when the newest names no car (follow-up questions)
 * @param current   the car on screen, if any: { makeId, model, year, trimId }
 * @returns {{ context: string, found: boolean }}
 */
export async function retrieve(index, texts, current) {
  let cand = null
  for (const text of texts.slice(0, 4)) {
    const c = findCandidates(index, text)
    if (c.models.length || c.makes.length) {
      // A follow-up may carry the year ("what about 2019?") while an earlier message named the car.
      const years = yearsIn(texts[0])
      cand = { ...c, years: years.length ? years : c.years, tokens: toks(texts[0]) }
      break
    }
  }

  const sections = []
  let budget = MAX_TRIMS

  if (cand) {
    const nameWords = new Set()
    cand.models.forEach(({ make, model }) => [...toks(make.name), ...toks(model.name)].forEach((w) => nameWords.add(w)))
    cand.makes.forEach((m) => toks(m.name).forEach((w) => nameWords.add(w)))
    const wanted = cand.tokens.filter((w) => !STOPWORDS.has(w) && !nameWords.has(w) && !/^(19|20)\d\d$/.test(w))
    const overlap = (t) => { const n = new Set(toks(t.name)); return wanted.filter((w) => n.has(w)).length }

    // 1. Models named in the question
    for (const { make, model } of cand.models) {
      if (budget <= 0) break
      const data = await loadMake(make.id).catch(() => null)
      if (!data) continue
      const years = pickYears(model.years, cand.years)
      const lines = []
      for (const year of years) {
        const trims = (data.models[model.name]?.[year] || [])
          .map((t, i) => ({ t, i, s: overlap(t) }))
          .sort((a, b) => b.s - a.s || a.i - b.i)
          .slice(0, Math.min(30, budget))
        budget -= trims.length
        trims.forEach(({ t }) => lines.push(describeTrim(make, model.name, year, t)))
      }
      const missing = cand.years.filter((y) => !model.years.includes(y))
      sections.push([
        `## ${make.name} ${model.name}`,
        `Model years in the database: ${model.years[model.years.length - 1]}-${model.years[0]}.`
          + (missing.length ? ` No data for model year ${missing.join(', ')}.` : ''),
        `Trims for ${years.join(', ')}:`,
        ...lines,
      ].join('\n'))
    }

    // 2. A make was named but no model: look for the words in trim names
    //    ("BMW M340i" lives under "3 Series"), else list the make's models.
    const modelMakes = new Set(cand.models.map((m) => m.make.id))
    for (const make of cand.makes.filter((m) => !modelMakes.has(m.id)).slice(0, 2)) {
      if (budget <= 0) break
      const data = await loadMake(make.id).catch(() => null)
      if (!data) continue
      const hits = []
      if (wanted.length) {
        for (const model of make.models) {
          for (const year of pickYears(model.years, cand.years)) {
            for (const t of data.models[model.name]?.[year] || []) {
              const s = overlap(t)
              if (s) hits.push({ s, year, model, t })
            }
          }
        }
      }
      hits.sort((a, b) => b.s - a.s || b.year - a.year)
      if (hits.length) {
        const top = hits.slice(0, Math.min(25, budget))
        budget -= top.length
        sections.push([`## ${make.name}: trims matching "${wanted.join(' ')}"`,
          ...top.map((h) => describeTrim(make, h.model.name, h.year, h.t))].join('\n'))
      } else {
        const list = make.models
          .filter((m) => !cand.years.length || cand.years.some((y) => m.years.includes(y)))
          .sort((a, b) => b.years[0] - a.years[0])
          .slice(0, 60)
          .map((m) => `- ${m.name} (${m.years[m.years.length - 1]}-${m.years[0]}) link=${buildHash({ makeId: make.id, model: m.name, year: m.years[0] })}`)
        sections.push([`## ${make.name} models${cand.years.length ? ` sold in ${cand.years.join(', ')}` : ''}`, ...list].join('\n'))
      }
    }
  }

  // 3. The car the visitor is looking at ("how much power does this one have?")
  if (current?.makeId && current.model && current.year) {
    const make = index.makes.find((m) => m.id === current.makeId)
    const data = make && await loadMake(make.id).catch(() => null)
    const trims = data?.models[current.model]?.[current.year] || []
    const trim = trims.find((t) => t.id === current.trimId) || trims[0]
    if (trim) {
      sections.push(`## Car currently on the visitor's screen\n${describeTrim(make, current.model, Number(current.year), trim)}`)
    }
  }

  return { context: sections.join('\n\n'), found: Boolean(cand) }
}
