// ── Unit conversions ─────────────────────────────────────────────────────────
export const hpToKw = (hp) => (hp ? Math.round(hp * 0.7457) : null)
export const mpgToL100 = (mpg) => (mpg ? (235.215 / mpg).toFixed(1) : null)
export const gpmToGpkm = (gpm) => (gpm ? Math.round(gpm / 1.60934) : null)
export const miToKm = (mi) => (mi ? Math.round(mi * 1.60934) : null)
export const cmToIn = (cm) => (cm ? (cm / 2.54).toFixed(1) : null)
export const kgToLb = (kg) => (kg ? Math.round(kg * 2.20462) : null)
export const cuFtToL = (ft3) => (ft3 ? Math.round(ft3 * 28.3168) : null)
export const fmtNum = (n) => (n == null ? null : Number(n).toLocaleString('en-US'))

// ── Drivetrain ───────────────────────────────────────────────────────────────
const DRIVE = {
  'front-wheel drive': 'FWD',
  'rear-wheel drive': 'RWD',
  'all-wheel drive': 'AWD',
  '4-wheel drive': '4WD',
  '4-wheel or all-wheel drive': 'AWD / 4WD',
  'part-time 4-wheel drive': 'Part-time 4WD',
  '2-wheel drive': '2WD',
}
export const formatDrive = (d) => (d ? DRIVE[d.toLowerCase()] || d : null)

/** "Automatic (AM-S8)" -> { type: 'Dual-clutch', gears: 8, label: '8-speed dual-clutch' } */
export function parseTransmission(raw) {
  if (!raw) return null
  const s = raw.toLowerCase()
  let type = s.startsWith('manual') ? 'Manual' : 'Automatic'
  let gears = null
  const spd = s.match(/(\d+)-spd/)
  const code = raw.match(/\(([A-Z-]+)(\d+)\)/)
  if (spd) gears = Number(spd[1])
  else if (code) gears = Number(code[2])
  const codeName = code ? code[1] : ''
  if (s.includes('variable gear') || codeName.startsWith('AV')) type = 'CVT'
  else if (codeName.startsWith('AM')) type = 'Dual-clutch'
  if (gears === 1) return { type: 'Single-speed', gears: 1, label: 'Single-speed' }
  const label =
    type === 'CVT' ? 'CVT' + (gears ? ` (${gears} steps)` : '')
    : gears ? `${gears}-speed ${type.toLowerCase()}`
    : type
  return { type, gears, label }
}

// ── Engine ───────────────────────────────────────────────────────────────────
export function isElectric(t) {
  return t.atv === 'EV' || t.fuel === 'Electricity'
}

export function aspiration(t) {
  if (isElectric(t) || t.atv === 'FCV') return null
  if (t.turbo && t.sc) return 'Twincharged'
  if (t.turbo) return 'Turbocharged'
  if (t.sc) return 'Supercharged'
  return t.displ ? 'Naturally aspirated' : null
}

/** Short engine summary, e.g. "3.0L 6-cyl turbo", "Electric", "2.5L 4-cyl hybrid" */
export function engineSummary(t) {
  if (isElectric(t)) return 'Electric'
  if (t.atv === 'FCV') return 'Hydrogen fuel cell'
  const parts = []
  if (t.displ) parts.push(`${t.displ.toFixed(1)}L`)
  if (t.cyl) parts.push(`${t.cyl}-cyl`)
  if (t.turbo && t.sc) parts.push('twincharged')
  else if (t.turbo) parts.push('turbo')
  else if (t.sc) parts.push('supercharged')
  if (t.atv === 'Hybrid') parts.push('hybrid')
  if (t.atv === 'Plug-in Hybrid') parts.push('plug-in hybrid')
  if (t.atv === 'Diesel' || t.fuel === 'Diesel') parts.push('diesel')
  return parts.join(' ') || null
}

export function powertrainType(t) {
  if (isElectric(t)) return 'Electric'
  if (t.atv === 'FCV') return 'Fuel cell'
  if (t.atv === 'Plug-in Hybrid') return 'Plug-in hybrid'
  if (t.atv === 'Hybrid') return 'Hybrid'
  if (t.atv === 'Diesel' || t.fuel === 'Diesel') return 'Diesel'
  if (t.atv === 'FFV') return 'Flex-fuel'
  if (t.atv && /CNG|LPG/.test(t.atv)) return t.atv
  return 'Gasoline'
}

const ENG_CODES = {
  SIDI: 'Direct injection',
  PFI: 'Port injection',
  FFS: 'Fuel injection',
  DOHC: 'DOHC',
  SOHC: 'SOHC',
  TRBO: 'Turbo',
  'S-CHARGE': 'Supercharged',
  GUZZLER: 'Gas guzzler',
  VTEC: 'VTEC',
  'VTEC-E': 'VTEC-E',
  ROTARY: 'Rotary',
  DSL: 'Diesel',
  FFV: 'Flex-fuel',
  'CA model': 'California model',
  '2 MODE': 'Two-mode hybrid',
  'POLICE': 'Police package',
}

/** EPA engine descriptor ("SIDI & PFI; Hybrid", "(FFS) DOHC") -> readable list */
export function engineNotes(raw) {
  if (!raw) return null
  const bits = raw
    .replace(/[()]/g, ' ')
    .split(/[;,&]|\s{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => ENG_CODES[b] || ENG_CODES[b.toUpperCase()] || b)
  return [...new Set(bits)].join(' · ') || null
}

/** One-line description used in the trim list */
export function trimSubtitle(t) {
  const trans = parseTransmission(t.trans)
  return [engineSummary(t), trans?.label, formatDrive(t.drive)].filter(Boolean).join(' · ')
}

export const trimTitle = (t) => t.trim || 'Base'
