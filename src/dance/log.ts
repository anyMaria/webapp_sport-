import { db as appDb, type AppDB } from '../data/db'
import { dayKey } from '../motivation/weeks'
import type { PracticeLog } from './types'

/** Dix minutes de danse dans la journée comptent comme une séance. */
export const DANCE_GOAL_SEC = 600
export const DANCE_WORKOUT_ID = 'danse'

/** Secondes dansées ce jour-là, toutes chorés confondues. */
export const secondsOn = (logs: PracticeLog[], day: string) => logs.filter((l) => dayKey(new Date(l.startedAt)) === day).reduce((n, l) => n + l.activeSec, 0)

/**
 * Inscrit la danse du jour dans le journal des séances dès que les dix minutes y sont, puis met sa durée à jour.
 * Une seule séance « danse » par jour : même identifiant sur tous les appareils. Rend vrai la première fois.
 */
export async function countDance(day: string, now = new Date(), d: AppDB = appDb): Promise<boolean> {
  return d.transaction('rw', d.practiceLogs, d.sessionLogs, async () => {
    const mine = (await d.practiceLogs.toArray()).filter((l) => dayKey(new Date(l.startedAt)) === day).sort((a, b) => a.startedAt.localeCompare(b.startedAt))
    const activeSec = Math.round(secondsOn(mine, day))
    if (activeSec < DANCE_GOAL_SEC) return false
    const id = `danse-${day}`
    const old = await d.sessionLogs.get(id)
    await d.sessionLogs.put({ id, workoutId: DANCE_WORKOUT_ID, startedAt: old?.startedAt ?? mine[0]!.startedAt, endedAt: now.toISOString(), activeSec, plannedSec: DANCE_GOAL_SEC, extensions: 0, isExpress: false, counted: true })
    return !old
  })
}
