import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarCheck } from 'lucide-react'
import { db } from '../data/db'
import { dayKey } from '../motivation/weeks'
import { Button } from '../ui/Button'
import { DANCE_LABEL, minutesOn, noteDance } from './log'
import s from '../app/app.module.css'
import c from './dance.module.css'

/** Temps dansé aujourd'hui, à noter dans « Ma semaine » d'une touche. */
export function Today() {
  const today = dayKey(new Date())
  const data = useLiveQuery(async () => ({
    minutes: minutesOn(await db.practiceLogs.toArray(), today),
    noted: (await db.activities.where('date').equals(today).toArray()).find((a) => a.label === DANCE_LABEL),
  }), [today])
  if (!data?.minutes) return null
  const upToDate = data.noted && (data.noted.durationMin ?? 0) >= data.minutes
  return (
    <div className={c.today}>
      <span className={s.msg}>{data.minutes} min de danse aujourd'hui</span>
      {upToDate ? <span className={c.meta}>Noté dans ta semaine</span> : <Button onClick={() => void noteDance(today, data.minutes)}><CalendarCheck size={20} aria-hidden="true" />Noter dans ma semaine</Button>}
    </div>
  )
}
