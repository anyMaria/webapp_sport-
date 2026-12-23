import { useEffect, useRef } from 'react'
import { db as appDb, type AppDB } from '../data/db'
import { newId } from '../data/importFile'
import { dayKey } from '../motivation/weeks'
import type { PracticeLog } from './types'

/** En dessous, on a juste ouvert l'écran. */
const MIN_SEC = 15

/** Note le temps vraiment passé à répéter, à chaque arrêt de la lecture. */
export function usePracticeLog(choreoId: string, playing: boolean, loops: number): void {
  const log = useRef<PracticeLog | null>(null)
  const loopsRef = useRef(loops)
  useEffect(() => { loopsRef.current = loops })
  useEffect(() => {
    if (!playing) return
    const t0 = Date.now()
    log.current ??= { id: newId(), choreoId, startedAt: new Date().toISOString(), activeSec: 0, loops: 0 }
    const l = log.current
    return () => {
      l.activeSec += (Date.now() - t0) / 1000
      l.loops = Math.max(l.loops, loopsRef.current)
      if (l.activeSec >= MIN_SEC) void appDb.practiceLogs.put({ ...l, activeSec: Math.round(l.activeSec) })
    }
  }, [playing, choreoId])
}

/** Minutes dansées ce jour-là, toutes chorés confondues. */
export const minutesOn = (logs: PracticeLog[], day: string) => Math.round(logs.filter((l) => dayKey(new Date(l.startedAt)) === day).reduce((n, l) => n + l.activeSec, 0) / 60)

export const DANCE_LABEL = 'Danse'
/** Une seule activité « Danse » par jour : la noter de nouveau met sa durée à jour. */
export async function noteDance(day: string, minutes: number, d: AppDB = appDb): Promise<void> {
  await d.transaction('rw', d.activities, async () => {
    const found = (await d.activities.where('date').equals(day).toArray()).find((a) => a.label === DANCE_LABEL)
    await d.activities.put({ createdAt: new Date().toISOString(), ...found, id: found?.id ?? newId(), date: day, label: DANCE_LABEL, durationMin: Math.max(1, minutes) })
  })
}
