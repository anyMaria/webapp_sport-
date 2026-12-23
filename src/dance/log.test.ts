import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { AppDB } from '../data/db'
import { minutesOn, noteDance } from './log'

describe('temps de danse', () => {
  it('additionne les répétitions du jour', () => {
    const log = (startedAt: string, activeSec: number) => ({ id: startedAt, choreoId: 'c', startedAt, activeSec, loops: 1 })
    expect(minutesOn([log('2026-12-23T12:00:00', 300), log('2026-12-23T13:00:00', 320), log('2026-12-22T12:00:00', 900)], '2026-12-23')).toBe(10)
  })
  it('ne crée qu’une activité par jour', async () => {
    const d = new AppDB('log-1')
    await noteDance('2026-12-23', 10, d)
    await noteDance('2026-12-23', 25, d)
    expect(await d.activities.toArray()).toMatchObject([{ label: 'Danse', date: '2026-12-23', durationMin: 25 }])
  })
})
