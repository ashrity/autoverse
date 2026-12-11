import SearchBox from './SearchBox'

export default function Header({ index, units, onUnitsChange, showSearch }) {
  return (
    <header className="sticky top-0 z-40 border-b border-surface-border bg-surface-base/85 backdrop-blur-md">
      <div className="mx-auto max-w-[1500px] flex items-center gap-4 px-4 sm:px-6 py-3">
        <a href="#/" className="flex items-center gap-3 shrink-0 group" aria-label="AutoVerse home">
          <div className="w-9 h-9 rounded-lg bg-accent flex items-center justify-center shadow-glow group-hover:scale-105 transition-transform">
            <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5" stroke="white" strokeWidth="1.8">
              <path d="M5 17H3a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14l4 4v4a2 2 0 0 1-2 2h-2" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="7.5" cy="17.5" r="2.5" />
              <circle cx="16.5" cy="17.5" r="2.5" />
              <path d="M5 9V7a2 2 0 0 1 2-2h6l2 4H5Z" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="hidden sm:block">
            <div className="font-display text-lg font-bold text-white tracking-widest leading-none">AUTOVERSE</div>
            <div className="text-[10px] text-slate-500 tracking-widest uppercase leading-none mt-1">The Automotive Encyclopedia</div>
          </div>
        </a>

        <div className="flex-1 flex justify-center min-w-0">
          {showSearch && index && <SearchBox index={index} compact />}
        </div>

        <div
          className="shrink-0 flex rounded-lg border border-surface-border bg-surface-card p-0.5 text-xs font-semibold"
          role="group"
          aria-label="Units"
        >
          {[['imperial', 'US'], ['metric', 'Metric']].map(([value, label]) => (
            <button
              key={value}
              onClick={() => onUnitsChange(value)}
              aria-pressed={units === value}
              className={`px-2.5 py-1.5 rounded-md transition-colors ${
                units === value ? 'bg-accent text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </header>
  )
}
