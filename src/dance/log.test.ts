import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { AppDB } from '../data/db'
import { computeStreak } from '../motivation/streak'
import { pouchesEarned } from '../stickers/schedule'
import { countDance, secondsOn } from './log'

const log = (startedAt: string, activeSec: number) => ({ id: startedAt, choreoId: 'c', startedAt, activeSec, loops: 0 })

describe('temps de danse', () => {
  it('additionne les répétitions du jour', () => {
    expect(secondsOn([log('2026-12-23T12:00:00', 300), log('2026-12-23T13:00:00', 320), log('2026-12-22T12:00:00', 900)], '2026-12-23')).toBe(620)
  })
  it('compte une séance à partir de dix minutes, une seule par jour', async () => {
    const d = new AppDB('log-1')
    await d.practiceLogs.put(log('2026-12-23T12:00:00', 580))
    expect(await countDance('2026-12-23', new Date('2026-12-23T12:10:00'), d)).toBe(false)
    expect(await d.sessionLogs.count()).toBe(0)
    await d.practiceLogs.put(log('2026-12-23T18:00:00', 30))
    expect(await countDance('2026-12-23', new Date('2026-12-23T18:01:00'), d)).toBe(true)
    await d.practiceLogs.put(log('2026-12-23T19:00:00', 300))
    expect(await countDance('2026-12-23', new Date('2026-12-23T19:05:00'), d)).toBe(false)
    const logs = await d.sessionLogs.toArray()
    expect(logs).toMatchObject([{ workoutId: 'danse', activeSec: 910, counted: true }])
    // Comme les autres séances : elle avance la semaine et donne une pochette.
    const r = computeStreak(logs, [], { weeklyGoal: 1, minInApp: 1, jokersPerMonth: 1, now: new Date('2026-12-23T20:00:00') })
    expect(r.current).toMatchObject({ inApp: 1, validated: true })
    expect(pouchesEarned(logs.filter((l) => l.counted).length)).toBe(1)
  })
})
