import { describe, expect, it } from 'vitest'
import { musicOfRef, rangeOfMark, rangeOfTake, refOfTake, takeOfRef } from './time'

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
