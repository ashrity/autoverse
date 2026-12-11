const THEMES = {
  red:    { border: 'border-red-500/25',    label: 'text-red-400',    bg: 'bg-red-500/10'    },
  orange: { border: 'border-orange-500/25', label: 'text-orange-400', bg: 'bg-orange-500/10' },
  blue:   { border: 'border-blue-500/25',   label: 'text-blue-400',   bg: 'bg-blue-500/10'   },
  green:  { border: 'border-green-500/25',  label: 'text-green-400',  bg: 'bg-green-500/10'  },
  purple: { border: 'border-purple-500/25', label: 'text-purple-400', bg: 'bg-purple-500/10' },
  teal:   { border: 'border-teal-500/25',   label: 'text-teal-400',   bg: 'bg-teal-500/10'   },
}

/**
 * One spec tile. Renders nothing when `value` is empty, so callers can list
 * every possible stat and only the available ones show up.
 */
export default function StatCard({ icon: Icon, label, value, unit, sub, accent = 'red', size = 'md' }) {
  if (value == null || value === '' || value === 0) return null
  const theme = THEMES[accent] ?? THEMES.red
  const isLongText = typeof value === 'string' && value.length > 14
  const valueSize = isLongText ? 'text-sm leading-snug' : size === 'lg' ? 'text-3xl' : 'text-xl'

  return (
    <div className={`relative overflow-hidden rounded-xl border ${theme.border} bg-surface-raised p-3.5 flex flex-col gap-0.5`}>
      <div className={`absolute -top-4 -left-4 w-16 h-16 rounded-full ${theme.bg} blur-xl pointer-events-none`} />
      <div className={`flex items-center gap-1.5 ${theme.label} text-[10px] font-bold uppercase tracking-widest`}>
        {Icon && <Icon size={11} />}
        <span>{label}</span>
      </div>
      <div className={`${valueSize} font-extrabold text-white tracking-tight mt-1 tabular-nums`}>
        {value}
        {unit && <span className="text-slate-400 font-semibold text-xs ml-1.5 tracking-normal">{unit}</span>}
      </div>
      {sub && <div className="text-slate-500 text-xs mt-0.5 leading-tight">{sub}</div>}
    </div>
  )
}
