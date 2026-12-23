import ui from '../ui/ui.module.css'
import c from './dance.module.css'

/** Les quatre vitesses qui servent partout, puis les autres, rangées dans les réglages. */
export const SPEEDS = [0.25, 0.5, 0.75, 1]
export const OTHER_SPEEDS = [0.6, 0.9, 1.25, 1.5]
export const rateText = (r: number) => `${String(r).replace('.', ',')}x`

export function Speeds({ rate, onRate, rates = SPEEDS, label = 'Vitesse' }: { rate: number; onRate: (rate: number) => void; rates?: number[]; label?: string }) {
  return (
    <div className={c.group} role="group" aria-label={label}>
      {/* Une vitesse choisie ailleurs reste lisible ici. */}
      <span className={ui.label}>{label}{rates === SPEEDS && !rates.includes(rate) ? ` · ${rateText(rate)}` : ''}</span>
      <div className={c.four}>{rates.map((r) => <button key={r} type="button" className={[c.pick, rate === r ? c.pickOn : ''].join(' ')} aria-pressed={rate === r} onClick={() => onRate(r)}>{rateText(r)}</button>)}</div>
    </div>
  )
}
