import { describe, expect, it } from 'vitest'
import { MAX_TRACK_SEC, peaksOf, tooLong } from './decode'
import { extractOf } from './musicPlayer'
import { mixDown, stretch, Stretcher } from './stretch'

const song = Float32Array.from({ length: 100 }, (_, i) => i + 1)

describe('extrait de musique', () => {
  it('met les passages bout à bout', () => {
    expect([...extractOf([song], 10, [{ startSec: 1, endSec: 1.3 }, { startSec: 5, endSec: 5.2 }])[0]!]).toEqual([11, 12, 13, 51, 52])
  })
  it('un passage seul n’est pas recopié', () => {
    expect(extractOf([song], 10, [{ startSec: 1, endSec: 2 }])[0]!.buffer).toBe(song.buffer)
  })
  it('avant le début et après la fin de la chanson : du silence, à la bonne place', () => {
    expect([...extractOf([song], 10, [{ startSec: -0.2, endSec: 0.2 }])[0]!]).toEqual([0, 0, 1, 2])
    expect([...extractOf([song], 10, [{ startSec: 9.8, endSec: 10.2 }])[0]!]).toEqual([99, 100, 0, 0])
    expect([...extractOf([song], 10, [{ startSec: 20, endSec: 20.2 }])[0]!]).toEqual([0, 0])
    expect([...extractOf([song], 10, [{ startSec: -5, endSec: -4.8 }])[0]!]).toEqual([0, 0])
  })
  it('la forme d’onde va de 0 à 1', () => {
    expect(peaksOf(Float32Array.from([0, 0.1, -0.5, 0.2]), 2)).toEqual([0.2, 1])
  })
})

describe('fichiers trop longs, refusés avant décodage', () => {
  it('accepte une chanson, refuse un mix d’une heure', () => {
    expect(tooLong(240, 9e6)).toBeNull()
    expect(tooLong(MAX_TRACK_SEC, 9e6)).toBeNull()
    expect(tooLong(3300, 39e6)).toContain('55 minutes')
  })
  it('durée inconnue : seulement les petits fichiers', () => {
    expect(tooLong(null, 5e6)).toBeNull()
    expect(tooLong(null, 40e6)).toContain('illisible')
  })
})

describe('son étiré par morceaux', () => {
  const sr = 8000
  const ch = [Float32Array.from({ length: sr * 2 }, (_, i) => Math.sin(i * 0.3) * Math.sin(i * 0.0021))]
  it.each([0.5, 0.75, 1, 1.5])('à %sx, donne exactement le même son que d’un bloc', (rate) => {
    const s = new Stretcher(ch, mixDown(ch), sr, rate)
    const got: number[] = []
    while (s.remaining) got.push(...s.read(700)[0]!)
    expect(got).toEqual([...stretch(ch, sr, rate)[0]!])
  })
  it('reprend au milieu avec la bonne durée restante', () => {
    expect(new Stretcher(ch, mixDown(ch), sr, 0.5, sr).remaining).toBe(sr * 2)
  })
})
