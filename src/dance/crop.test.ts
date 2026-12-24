import { describe, expect, it } from 'vitest'
import { splitAt, wholeVideo, type Segment } from '../import/segments'
import { cropAt, keptRange } from './crop'

const show = (segs: Segment[]) => segs.map((s) => `${s.startSec}-${s.endSec}${s.kept ? '' : ' retiré'}`)
/** Jointifs du début à la fin, au moins 1 s chacun. */
const sound = (segs: Segment[], total: number) => {
  expect(segs[0]!.startSec).toBe(0)
  expect(segs[segs.length - 1]!.endSec).toBe(total)
  segs.forEach((s, i) => { expect(s.endSec - s.startSec).toBeGreaterThanOrEqual(1); if (i) expect(s.startSec).toBe(segs[i - 1]!.endSec) })
}

describe('garder un passage de la chanson', () => {
  const whole = wholeVideo(100, 'Partie 1')
  it('retire ce qui est avant le début et après la fin', () => {
    const segs = cropAt(cropAt(whole, 'start', 12.3, 100), 'end', 60, 100)
    expect(show(segs)).toEqual(['0-12.3 retiré', '12.3-60', '60-100 retiré'])
    expect(segs[1]!.name).toBe('Partie 1')
    expect(keptRange(segs)).toEqual({ startSec: 12.3, endSec: 60 })
  })
  it('se reprend dans les deux sens', () => {
    const first = cropAt(cropAt(whole, 'start', 20, 100), 'end', 60, 100)
    expect(show(cropAt(first, 'start', 10, 100))).toEqual(['0-10 retiré', '10-60', '60-100 retiré'])
    expect(show(cropAt(first, 'end', 80, 100))).toEqual(['0-20 retiré', '20-80', '80-100 retiré'])
    expect(show(cropAt(first, 'start', 0.4, 100))).toEqual(['0-60', '60-100 retiré'])
  })
  it('un début posé après la fin repousse la fin, et l’inverse', () => {
    const first = cropAt(cropAt(whole, 'start', 20, 100), 'end', 40, 100)
    expect(show(cropAt(first, 'start', 70, 100))).toEqual(['0-70 retiré', '70-100'])
    expect(show(cropAt(first, 'end', 10, 100))).toEqual(['0-10', '10-100 retiré'])
  })
  it('garde les coupes et les noms déjà posés à l’intérieur', () => {
    let segs = splitAt(whole, whole[0]!.id, 30, 'Partie')
    segs = splitAt(segs, segs[1]!.id, 60, 'Partie').map((s, i) => (i === 1 ? { ...s, name: 'Refrain' } : s))
    const out = cropAt(cropAt(segs, 'start', 10, 100), 'end', 90, 100)
    expect(show(out)).toEqual(['0-10 retiré', '10-30', '30-60', '60-90', '90-100 retiré'])
    expect(out.map((s) => s.name)).toEqual(['Avant', 'Partie 1', 'Refrain', 'Partie 3', 'Après'])
    // Moins d'une seconde d'une partie : elle disparaît, la suivante prend le relais.
    expect(show(cropAt(segs, 'start', 29.5, 100))).toEqual(['0-29.5 retiré', '29.5-60', '60-100'])
  })
  it('reste jointif partout, à tous les instants', () => {
    let segs = whole
    for (const [i, t] of [0, 0.5, 99.8, 50, 50.4, 1, 100, 33.3, 33.9, 98.9].entries()) {
      segs = cropAt(segs, i % 2 ? 'end' : 'start', t, 100)
      sound(segs, 100)
      expect(keptRange(segs)).not.toBeNull()
    }
  })
})
