import { useEffect } from 'react'
import { create } from 'zustand'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../data/db'
import { newId } from '../data/importFile'
import { dayKey } from '../motivation/weeks'
import { syncUnlocks } from '../stickers/sync'
import { countDance, DANCE_GOAL_SEC, secondsOn } from './log'
import type { PracticeLog } from './types'

/** Sans lecture ni toucher pendant deux minutes, le chrono s'arrête : l'iPad est resté posé. */
const IDLE_MS = 120_000
const SAVE_EVERY_SEC = 15

interface DanceClock {
  on: boolean
  /** Total du jour en secondes, quand le chrono tourne. */
  sec: number
  /** Les dix minutes viennent d'être atteintes : à fêter. */
  reached: boolean
}
export const useDanceClock = create<DanceClock>(() => ({ on: false, sec: 0, reached: false }))
const set = useDanceClock.setState

let row: PracticeLog | null = null
let before = 0
let saved = 0
let lastTick = 0
let lastSign = 0
let players = 0

export function startClock(choreoId = ''): void {
  if (useDanceClock.getState().on) { if (row && !row.choreoId) row.choreoId = choreoId; return }
  const mine: PracticeLog = { id: newId(), choreoId, startedAt: new Date().toISOString(), activeSec: 0, loops: 0 }
  row = mine
  before = saved = 0
  lastTick = lastSign = Date.now()
  set({ on: true, sec: 0 })
  void db.practiceLogs.toArray().then((logs) => {
    if (row !== mine) return
    before = secondsOn(logs.filter((l) => l.id !== mine.id), dayKey(new Date(mine.startedAt)))
    set({ sec: before + mine.activeSec })
  })
}

async function save(): Promise<void> {
  if (!row || row.activeSec < 1) return
  saved = row.activeSec
  await db.practiceLogs.put({ ...row, activeSec: Math.round(row.activeSec) })
  if (await countDance(dayKey(new Date(row.startedAt)))) {
    await syncUnlocks()
    set({ reached: true })
  }
}

export function pauseClock(): void {
  if (!useDanceClock.getState().on) return
  void save()
  set({ on: false })
}

/** Appelé chaque seconde. `counts` : on est sur un écran où l'on danse, pas en train de découper. */
export function tickClock(counts: boolean): void {
  const now = Date.now()
  const dt = Math.min(2, (now - lastTick) / 1000)
  lastTick = now
  if (!row || !counts || !useDanceClock.getState().on || document.visibilityState === 'hidden') return
  if (!players && now - lastSign > IDLE_MS) { pauseClock(); return }
  if (dayKey(new Date(row.startedAt)) !== dayKey(new Date(now))) { const { choreoId } = row; pauseClock(); startClock(choreoId); return }
  const was = before + row.activeSec
  row.activeSec += dt
  const sec = before + row.activeSec
  set({ sec })
  if (row.activeSec - saved >= SAVE_EVERY_SEC || (was < DANCE_GOAL_SEC && sec >= DANCE_GOAL_SEC)) void save()
}
export const signClock = () => { lastSign = Date.now() }

const PAUSE = 'danse-pause'
/** Coupe ce qui joue, le temps d'ouvrir une pochette. */
export const pausePlayers = () => { window.dispatchEvent(new Event(PAUSE)) }
export const onPausePlayers = (fn: () => void) => { window.addEventListener(PAUSE, fn); return () => window.removeEventListener(PAUSE, fn) }

/** Une lecture ou une prise lance le chrono toute seule. */
export function useDancing(choreoId: string, playing: boolean): void {
  useEffect(() => {
    if (!playing) return
    startClock(choreoId)
    players += 1
    return () => { players -= 1; signClock() }
  }, [playing, choreoId])
}

/** Danse du jour, à jour que le chrono tourne ou non. */
export function useDanceToday(): { sec: number; on: boolean; counted: boolean } {
  const { on, sec } = useDanceClock()
  const today = dayKey(new Date())
  const stored = useLiveQuery(async () => ({ sec: secondsOn(await db.practiceLogs.toArray(), today), counted: !!(await db.sessionLogs.get(`danse-${today}`)) }), [today])
  return { on, sec: on ? sec : stored?.sec ?? 0, counted: stored?.counted ?? false }
}
