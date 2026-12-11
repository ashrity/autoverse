import { useEffect, useState } from 'react'
import { Box, ExternalLink, Play } from 'lucide-react'

/**
 * Interactive Sketchfab 3D viewer. Shows a poster first and only loads the
 * (heavy) WebGL embed once the visitor presses play.
 */
export default function ModelViewer({ models }) {
  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(false)

  useEffect(() => { setIdx(0); setPlaying(false) }, [models])

  const current = models[Math.min(idx, models.length - 1)]
  if (!current) return null

  const src = `${current.embedUrl}?autostart=1&ui_theme=dark&ui_infos=0&ui_hint=1&ui_inspector=0&ui_settings=0&ui_annotations=0&dnt=1`

  return (
    <div className="flex flex-col h-full">
      <div className="relative flex-1 min-h-0 bg-black/50">
        {playing ? (
          <iframe
            key={current.uid}
            title={`3D model: ${current.name}`}
            src={src}
            className="absolute inset-0 w-full h-full border-0"
            allow="autoplay; fullscreen; xr-spatial-tracking"
            allowFullScreen
          />
        ) : (
          <button
            onClick={() => setPlaying(true)}
            className="group absolute inset-0 w-full h-full"
            aria-label={`Load interactive 3D model: ${current.name}`}
          >
            {current.poster && (
              <img src={current.poster} alt="" className="absolute inset-0 w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
            )}
            <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20" />
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-3">
              <span className="w-16 h-16 rounded-full bg-accent flex items-center justify-center shadow-glow group-hover:scale-110 transition-transform">
                <Play size={26} className="text-white ml-1" fill="currentColor" />
              </span>
              <span className="text-sm font-semibold text-white drop-shadow">Explore in 3D</span>
              <span className="text-[11px] text-slate-300 drop-shadow">Drag to rotate · scroll to zoom</span>
            </span>
          </button>
        )}
      </div>

      <div className="border-t border-surface-border bg-surface-raised px-3 py-2.5 flex flex-col gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
          <Box size={12} className="text-accent shrink-0" />
          <span className="truncate">
            <a href={current.url} target="_blank" rel="noreferrer" className="text-slate-200 hover:text-accent font-medium">
              {current.name}
            </a>{' '}
            by{' '}
            {current.authorUrl
              ? <a href={current.authorUrl} target="_blank" rel="noreferrer" className="hover:text-accent">{current.author}</a>
              : current.author}
            {current.license && <span className="text-slate-600"> · {current.license}</span>}
          </span>
          <a href={current.url} target="_blank" rel="noreferrer" className="ml-auto shrink-0 text-slate-500 hover:text-accent flex items-center gap-1" title="Open on Sketchfab">
            Sketchfab <ExternalLink size={10} />
          </a>
        </div>

        {models.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {models.map((m, i) => (
              <button
                key={m.uid}
                onClick={() => { setIdx(i); setPlaying(false) }}
                title={m.name}
                aria-label={`3D model ${i + 1}: ${m.name}`}
                className={`relative shrink-0 w-20 h-14 rounded-lg overflow-hidden border-2 transition-all ${
                  i === idx ? 'border-accent' : 'border-surface-border opacity-60 hover:opacity-100'
                }`}
              >
                {m.thumb && <img src={m.thumb} alt="" loading="lazy" className="w-full h-full object-cover" />}
              </button>
            ))}
          </div>
        )}
        <p className="text-[10px] text-slate-600 leading-snug">
          Community-made model, picked as the closest match for this year and trim — details may differ from the exact car.
        </p>
      </div>
    </div>
  )
}
