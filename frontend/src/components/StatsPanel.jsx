import {
  Zap, Gauge, Cog, Fuel, Car, Maximize2, Weight, Leaf, Users, Activity,
  Hash, Wind, Battery, DollarSign, Package, Route, Award, Scale,
} from 'lucide-react'
import StatCard from './StatCard'
import {
  hpToKw, mpgToL100, gpmToGpkm, miToKm, cmToIn, kgToLb, cuFtToL, fmtNum,
  formatDrive, parseTransmission, aspiration, engineNotes, isElectric, powertrainType,
} from '../lib/formatters'

const Section = ({ title, note, children }) => {
  const kids = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean)
  if (kids.length === 0) return null
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h3 className="section-title">{title}</h3>
        {note && <span className="text-[10px] text-slate-600 text-right">{note}</span>}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">{children}</div>
    </section>
  )
}

/** Efficiency in the chosen unit system. EVs report MPGe. */
function economy(mpg, metric, electric) {
  if (!mpg) return {}
  if (electric) {
    const kwh100mi = 3370.5 / mpg // 33.705 kWh per gallon-equivalent
    return metric
      ? { value: (kwh100mi / 1.60934).toFixed(1), unit: 'kWh/100km', sub: `${mpg} MPGe` }
      : { value: mpg, unit: 'MPGe', sub: `${kwh100mi.toFixed(0)} kWh/100 mi` }
  }
  return metric
    ? { value: mpgToL100(mpg), unit: 'L/100km', sub: `${mpg} MPG` }
    : { value: mpg, unit: 'MPG', sub: `${mpgToL100(mpg)} L/100km` }
}

export default function StatsPanel({ trim: t, units, dims, dimsLoading }) {
  const metric = units === 'metric'
  const electric = isElectric(t)
  const trans = parseTransmission(t.trans)
  const kw = hpToKw(t.hp)

  const len = (cm) => (metric
    ? { value: cm ? fmtNum(Math.round(cm * 10)) : null, unit: 'mm', sub: cm ? `${cmToIn(cm)} in` : null }
    : { value: cmToIn(cm), unit: 'in', sub: cm ? `${fmtNum(Math.round(cm * 10))} mm` : null })

  const curbLb = kgToLb(dims?.curbKg)
  const lbPerHp = curbLb && t.hp ? (curbLb / t.hp).toFixed(1) : null
  const hpPerTonne = dims?.curbKg && t.hp ? Math.round(t.hp / (dims.curbKg / 1000)) : null

  return (
    <div className="flex flex-col gap-7">
      <Section title="Performance & engine" note={t.hp ? 'Horsepower: EPA-rated' : null}>
        <StatCard icon={Zap} label="Horsepower" accent="red" size="lg"
          value={metric ? kw : t.hp} unit={metric ? 'kW' : 'hp'}
          sub={t.hp ? (metric ? `${t.hp} hp` : `${kw} kW`) : null} />
        <StatCard icon={Scale} label="Power-to-weight" accent="red"
          value={metric ? hpPerTonne : lbPerHp} unit={metric ? 'hp/tonne' : 'lb/hp'} />
        <StatCard icon={Cog} label="Displacement" accent="orange"
          value={t.displ ? t.displ.toFixed(1) : null} unit="L"
          sub={t.displ ? `${fmtNum(Math.round(t.displ * 1000))} cc` : null} />
        <StatCard icon={Hash} label="Cylinders" accent="orange" value={t.cyl} />
        <StatCard icon={Wind} label="Aspiration" accent="orange" value={aspiration(t)} />
        <StatCard icon={Battery} label={electric ? 'Motor' : 'Hybrid system'} accent="orange" value={t.motor} />
        <StatCard icon={Activity} label="Engine notes" accent="orange" value={engineNotes(t.eng)} />
      </Section>

      <Section title="Drivetrain">
        <StatCard icon={Car} label="Drive" accent="green" value={formatDrive(t.drive)} sub={t.drive} />
        <StatCard icon={Cog} label="Transmission" accent="green" value={trans?.type} sub={t.trans} />
        <StatCard icon={Hash} label="Gears" accent="green" value={trans?.gears > 1 ? trans.gears : null} />
      </Section>

      <Section title="Efficiency" note="EPA estimates">
        <StatCard icon={Gauge} label="Combined" accent="teal" size="lg" {...economy(t.comb, metric, electric)} />
        <StatCard icon={Gauge} label="City" accent="teal" {...economy(t.city, metric, electric)} />
        <StatCard icon={Gauge} label="Highway" accent="teal" {...economy(t.hwy, metric, electric)} />
        {t.combA && (
          <StatCard icon={Gauge} label={t.atv === 'Plug-in Hybrid' ? 'Combined (electric)' : `Combined (${t.fuel2 || 'alt fuel'})`}
            accent="teal" {...economy(t.combA, metric, t.atv === 'Plug-in Hybrid')} />
        )}
        <StatCard icon={Route} label={electric ? 'Range' : 'Electric range'} accent="teal"
          value={metric ? miToKm(t.range) : t.range} unit={metric ? 'km' : 'mi'}
          sub={t.range ? (metric ? `${t.range} mi` : `${miToKm(t.range)} km`) : null} />
        <StatCard icon={Battery} label="Charge time (240V)" accent="teal" value={t.charge240} unit="hrs" />
        <StatCard icon={Fuel} label="Fuel" accent="teal" value={t.fuel} sub={powertrainType(t)} />
        <StatCard icon={Leaf} label="CO₂ (tailpipe)" accent="teal"
          value={metric ? gpmToGpkm(t.co2) : t.co2} unit={metric ? 'g/km' : 'g/mi'}
          sub={t.co2 ? (metric ? `${t.co2} g/mi` : `${gpmToGpkm(t.co2)} g/km`) : null} />
        <StatCard icon={DollarSign} label="Annual fuel cost" accent="teal"
          value={t.fuelCost ? `$${fmtNum(t.fuelCost)}` : null} sub="EPA estimate, 15k mi/yr" />
        <StatCard icon={Award} label="EPA fuel economy score" accent="teal" value={t.feScore} unit="/ 10" />
        <StatCard icon={Award} label="EPA greenhouse score" accent="teal" value={t.ghgScore} unit="/ 10" />
      </Section>

      <Section
        title="Dimensions & weight"
        note={dims ? `NHTSA data for “${dims.matched}”` : dimsLoading ? 'Looking up dimensions…' : null}
      >
        <StatCard icon={Maximize2} label="Length" accent="purple" {...len(dims?.lengthCm)} />
        <StatCard icon={Maximize2} label="Width" accent="purple" {...len(dims?.widthCm)} />
        <StatCard icon={Maximize2} label="Height" accent="purple" {...len(dims?.heightCm)} />
        <StatCard icon={Maximize2} label="Wheelbase" accent="purple" {...len(dims?.wheelbaseCm)} />
        <StatCard icon={Weight} label="Curb weight" accent="purple"
          value={metric ? fmtNum(dims?.curbKg) : fmtNum(curbLb)} unit={metric ? 'kg' : 'lb'}
          sub={dims?.curbKg ? (metric ? `${fmtNum(curbLb)} lb` : `${fmtNum(dims.curbKg)} kg`) : null} />
        <StatCard icon={Scale} label="Weight split (F/R)" accent="purple" value={dims?.weightDist} unit="%" />
        <StatCard icon={Users} label="Passenger volume" accent="purple"
          value={metric ? fmtNum(cuFtToL(t.paxVol)) : t.paxVol} unit={metric ? 'L' : 'cu ft'} />
        <StatCard icon={Package} label="Cargo volume" accent="purple"
          value={metric ? fmtNum(cuFtToL(t.cargoVol)) : t.cargoVol} unit={metric ? 'L' : 'cu ft'} />
        <StatCard icon={Car} label="EPA size class" accent="purple" value={t.cls} />
      </Section>
    </div>
  )
}
