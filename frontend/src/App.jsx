import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import Header from './components/Header'
import Home from './components/Home'
import MakeView from './components/MakeView'
import CarView from './components/CarView'
import Assistant from './components/Assistant'
import { loadIndex, loadMake } from './lib/data'
import { navigate, useRoute } from './lib/router'
import { useRecent, useStored } from './lib/storage'

const Centered = ({ children }) => (
  <div className="flex flex-col items-center justify-center gap-3 py-32 px-6 text-center text-slate-400 text-sm">{children}</div>
)

export default function App() {
  const route = useRoute()
  const [index, setIndex] = useState(null)
  const [makeData, setMakeData] = useState(null)
  const [error, setError] = useState(null)
  const [units, setUnits] = useStored('autoverse.units', 'imperial')
  const { recent, add: addRecent, clear: clearRecent } = useRecent()

  useEffect(() => {
    loadIndex().then(setIndex).catch(() => setError('Could not load the car database. Check your connection and reload.'))
  }, [])

  const makeIdx = index && route.makeId ? index.makes.find((m) => m.id === route.makeId) : null
  const modelIdx = makeIdx && route.model ? makeIdx.models.find((m) => m.name === route.model) : null

  // Normalise incomplete or stale URLs (unknown make/model -> closest valid page,
  // missing year -> newest year).
  useEffect(() => {
    if (!index || !route.makeId) return
    if (!makeIdx) return navigate(null, { replace: true })
    if (!route.model) return
    if (!modelIdx) return navigate({ makeId: makeIdx.id }, { replace: true })
    if (!route.year || !modelIdx.years.includes(Number(route.year))) {
      navigate({ makeId: makeIdx.id, model: modelIdx.name, year: modelIdx.years[0] }, { replace: true })
    }
  }, [index, route, makeIdx, modelIdx])

  // Load the selected make's trims
  useEffect(() => {
    if (!makeIdx || !route.model) return undefined
    let alive = true
    setMakeData((d) => (d?.id === makeIdx.id ? d : null))
    loadMake(makeIdx.id)
      .then((d) => { if (alive) setMakeData({ id: makeIdx.id, ...d }) })
      .catch(() => { if (alive) setError(`Could not load ${makeIdx.name} data. Check your connection and reload.`) })
    return () => { alive = false }
  }, [makeIdx, route.model])

  useEffect(() => { window.scrollTo(0, 0) }, [route.makeId, route.model])

  const carReady = makeIdx && modelIdx && route.year && modelIdx.years.includes(Number(route.year)) && makeData?.id === makeIdx.id

  let page
  if (error) {
    page = (
      <Centered>
        <AlertTriangle size={28} className="text-accent" />
        <p role="alert">{error}</p>
        <button onClick={() => window.location.reload()} className="chip">Reload</button>
      </Centered>
    )
  } else if (!index) {
    page = <Centered><Loader2 size={28} className="text-accent animate-spin" />Loading car database…</Centered>
  } else if (!route.makeId || !makeIdx) {
    page = <Home index={index} recent={recent} onClearRecent={clearRecent} />
  } else if (!route.model) {
    page = <MakeView key={makeIdx.id} make={makeIdx} />
  } else if (!carReady) {
    page = <Centered><Loader2 size={28} className="text-accent animate-spin" />Loading {makeIdx.name}…</Centered>
  } else {
    page = <CarView index={index} makeIdx={makeIdx} makeData={makeData} route={route} units={units} onViewed={addRecent} />
  }

  return (
    <div className="min-h-screen bg-surface-base bg-grid">
      <Header index={index} units={units} onUnitsChange={setUnits} showSearch={Boolean(route.makeId)} />
      <main>{page}</main>
      <Assistant index={index} route={route} />
    </div>
  )
}
