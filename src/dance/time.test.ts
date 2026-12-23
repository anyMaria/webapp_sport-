import { describe, expect, it } from 'vitest'
import type { Take } from './types'
import { filmedHere, keepDelay, musicOfRef, rangeOfMark, rangeOfTake, refOfTake, retime, takeOfRef, takeTiming, USUAL_DELAY_SEC, usualDelay } from './time'

const take = { refStartSec: 12, delaySec: 0.2, rate: 0.5, durationSec: 20 }

describe('temps de la prise et du professeur', () => {
  it('fait l’aller-retour à toutes les vitesses', () => {
    for (const rate of [0.5, 0.75, 1, 1.5]) for (const t of [0, 3.3, 19]) expect(takeOfRef({ ...take, rate }, refOfTake({ ...take, rate }, t))).toBeCloseTo(t, 9)
  })
  it('à mi-vitesse, 10 s de prise couvrent 5 s de vidéo', () => {
    expect(refOfTake(take, 10.2) - refOfTake(take, 0.2)).toBeCloseTo(5)
    expect(refOfTake(take, 0.2)).toBeCloseTo(12)
  })
  it('borne le passage couvert à la vidéo', () => {
    expect(rangeOfTake({ ...take, delaySec: 0 }, 100)).toEqual({ startSec: 12, endSec: 22 })
    expect(rangeOfTake({ ...take, delaySec: 0, refStartSec: -1 }, 5)).toEqual({ startSec: 0, endSec: 5 })
  })
  it('retravaille 3 s avant et 3 s après l’erreur, sans sortir de la vidéo', () => {
    expect(rangeOfMark(10, 60)).toEqual({ startSec: 7, endSec: 13 })
    expect(rangeOfMark(1, 60)).toEqual({ startSec: 0, endSec: 4 })
    expect(rangeOfMark(59, 60)).toEqual({ startSec: 56, endSec: 60 })
  })
  it('suit le calage de la musique', () => {
    expect(musicOfRef({ musicOffsetSec: 7 }, 3)).toBe(10)
    expect(musicOfRef({}, 3)).toBe(3)
  })
})

describe('départ de la prise', () => {
  it('retrouve le retard de la première image', () => expect(takeTiming(10, 9.6)).toEqual({ durationSec: 9.6, leadSec: expect.closeTo(0.4, 6) as number }))
  it('ignore une durée illisible ou absurde', () => {
    expect(takeTiming(10, null)).toEqual({ durationSec: 10, leadSec: 0 })
    expect(takeTiming(10, 3)).toEqual({ durationSec: 10, leadSec: 0 })
  })
  it('recale une seule fois une ancienne prise', () => {
    const old = { ...take, id: 'a', delaySec: 0, durationSec: 10, rate: 0.5 } as unknown as Take
    const fixed = retime(old, 10.2)
    expect(fixed).toMatchObject({ refStartSec: expect.closeTo(11.9, 6) as number, durationSec: 10.2, delaySec: USUAL_DELAY_SEC, timed: true })
    expect(retime({ ...old, ...fixed }, 10.2)).toBeNull()
    expect(retime(old, Infinity)).toBeNull()
  })
  it('retient le réglage de la dernière prise filmée ici, et d’elle seule', () => {
    const m = new Map<string, string>()
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
    expect(usualDelay(store)).toBe(USUAL_DELAY_SEC)
    filmedHere(store, 'a')
    keepDelay(store, 'autre', 0.5)
    expect(usualDelay(store)).toBe(USUAL_DELAY_SEC)
    keepDelay(store, 'a', 0.25)
    expect(usualDelay(store)).toBe(0.25)
  })
})
