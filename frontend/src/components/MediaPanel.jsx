import { useEffect, useState } from 'react'
import { Box, Camera, ExternalLink, ImageOff, Loader2 } from 'lucide-react'
import ModelViewer from './ModelViewer'
import ImageGallery from './ImageGallery'
import { fetch3DModels, fetchPhotos } from '../lib/media'

/** 3D model (when one exists for this car) with photos as the fallback. */
export default function MediaPanel({ car, carName }) {
  const [models, setModels] = useState(null)   // null = loading
  const [photos, setPhotos] = useState(null)
  const [tab, setTab] = useState(null)         // null = automatic

  const key = `${car.makeId}/${car.model}/${car.year}/${car.trim.name}`
  useEffect(() => {
    let alive = true
    setModels(null); setPhotos(null); setTab(null)
    fetch3DModels(car).then((m) => alive && setModels(m)).catch(() => alive && setModels([]))
    fetchPhotos(car).then((p) => alive && setPhotos(p)).catch(() => alive && setPhotos([]))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const loading = models === null || photos === null
  const has3D = models?.length > 0
  const hasPhotos = photos?.length > 0
  // 3D is preferred; before the 3D search answers, show photos if they are ready.
  const active = tab ?? (has3D ? '3d' : hasPhotos ? 'photos' : models === null ? null : 'photos')

  const tabs = [
    { id: '3d', label: '3D model', icon: Box, count: models?.length, ready: models !== null },
    { id: 'photos', label: 'Photos', icon: Camera, count: photos?.length, ready: photos !== null },
  ]

  return (
    <div className="rounded-2xl border border-surface-border bg-surface-card overflow-hidden flex flex-col h-[58vh] min-h-[340px] lg:h-[calc(100vh-11rem)] lg:max-h-[720px]">
      <div className="flex items-center gap-1 border-b border-surface-border px-2 py-1.5" role="tablist">
        {tabs.map(({ id, label, icon: Icon, count, ready }) => (
          <button
            key={id}
            role="tab"
            aria-selected={active === id}
            disabled={ready && !count}
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors
              disabled:opacity-40 disabled:cursor-not-allowed
              ${active === id ? 'bg-accent/15 text-white' : 'text-slate-400 hover:text-white'}`}
          >
            <Icon size={13} className={active === id ? 'text-accent' : ''} />
            {label}
            {!ready ? <Loader2 size={11} className="animate-spin text-slate-500" />
              : <span className="text-slate-500 tabular-nums">{count}</span>}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0">
        {active === '3d' && has3D && <ModelViewer models={models} />}
        {active === 'photos' && hasPhotos && <ImageGallery images={photos} carName={carName} />}
        {(active === null || (active === 'photos' && photos === null) || (active === '3d' && models === null)) && (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-slate-500 text-sm">
            <Loader2 size={28} className="text-accent animate-spin" />
            Finding 3D models and photos…
          </div>
        )}
        {!loading && !has3D && !hasPhotos && (
          <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-surface-raised border border-surface-border flex items-center justify-center">
              <ImageOff size={24} className="text-slate-600" />
            </div>
            <p className="text-slate-300 text-sm font-medium">No free 3D model or photo found for this car</p>
            <div className="flex flex-wrap justify-center gap-4 text-xs">
              <a className="text-accent hover:underline flex items-center gap-1" target="_blank" rel="noreferrer"
                href={`https://sketchfab.com/search?q=${encodeURIComponent(carName)}&type=models`}>
                Search Sketchfab <ExternalLink size={10} />
              </a>
              <a className="text-accent hover:underline flex items-center gap-1" target="_blank" rel="noreferrer"
                href={`https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(carName)}&ns6=1`}>
                Search Wikimedia Commons <ExternalLink size={10} />
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
