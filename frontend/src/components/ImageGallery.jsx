import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, Image as ImageIcon, Loader2 } from 'lucide-react'

export default function ImageGallery({ images, carName }) {
  const [idx, setIdx] = useState(0)
  const [failed, setFailed] = useState(() => new Set())
  const [loadedUrl, setLoadedUrl] = useState(null)

  useEffect(() => { setIdx(0); setFailed(new Set()) }, [images])

  const visible = images.filter((img) => !failed.has(img.url))
  const count = visible.length
  const safeIdx = Math.min(idx, Math.max(count - 1, 0))
  const current = visible[safeIdx]

  const prev = useCallback(() => setIdx((i) => (Math.min(i, count - 1) - 1 + count) % count), [count])
  const next = useCallback(() => setIdx((i) => (Math.min(i, count - 1) + 1) % count), [count])

  useEffect(() => {
    if (count < 2) return undefined
    const handler = (e) => {
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowLeft') prev()
      if (e.key === 'ArrowRight') next()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [prev, next, count])

  if (!current) return null
  const markFailed = (url) => setFailed((s) => new Set(s).add(url))

  return (
    <div className="flex flex-col h-full">
      <div className="relative flex-1 min-h-0 bg-black/50">
        {loadedUrl !== current.url && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 size={28} className="text-accent animate-spin" />
          </div>
        )}
        <img
          key={current.url}
          src={current.url}
          alt={current.title || carName}
          onLoad={() => setLoadedUrl(current.url)}
          onError={() => markFailed(current.url)}
          draggable={false}
          className={`absolute inset-0 w-full h-full object-contain select-none transition-opacity duration-300 ${
            loadedUrl === current.url ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {count > 1 && (
          <>
            <button onClick={prev} aria-label="Previous photo" className="gallery-arrow left-2"><ChevronLeft size={18} /></button>
            <button onClick={next} aria-label="Next photo" className="gallery-arrow right-2"><ChevronRight size={18} /></button>
            <div className="absolute top-3 right-3 bg-black/60 backdrop-blur-sm rounded-md px-2 py-0.5 text-xs text-slate-300 font-medium tabular-nums">
              {safeIdx + 1} / {count}
            </div>
          </>
        )}
        {current.exactYear && (
          <div className="absolute top-3 left-3 bg-black/60 backdrop-blur-sm rounded-md px-2 py-0.5 text-[10px] text-green-400 font-semibold">
            Model-year match
          </div>
        )}
      </div>

      <div className="border-t border-surface-border bg-surface-raised px-3 py-2.5 flex flex-col gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
          <ImageIcon size={12} className="text-accent shrink-0" />
          <span className="truncate" title={current.title}>
            <span className="text-slate-200">{current.title}</span>
            {current.artist && <> · {current.artist}</>}
            {current.license && <span className="text-slate-600"> · {current.license}</span>}
          </span>
          {current.sourceUrl && (
            <a href={current.sourceUrl} target="_blank" rel="noreferrer" className="ml-auto shrink-0 text-slate-500 hover:text-accent flex items-center gap-1">
              {current.source} <ExternalLink size={10} />
            </a>
          )}
        </div>

        {count > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {visible.map((img, i) => (
              <button
                key={img.url}
                onClick={() => setIdx(i)}
                aria-label={`Photo ${i + 1}`}
                className={`shrink-0 w-20 h-14 rounded-lg overflow-hidden border-2 transition-all ${
                  i === safeIdx ? 'border-accent' : 'border-surface-border opacity-60 hover:opacity-100'
                }`}
              >
                <img src={img.url} alt="" loading="lazy" onError={() => markFailed(img.url)} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
