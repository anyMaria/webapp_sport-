import { describe, expect, it } from 'vitest'
import { correction, loopError } from './follow'

describe('correction', () => {
  it('ne touche à rien quand la vidéo est calée', () => expect(correction(0.005, 0.75)).toEqual({ kind: 'rate', rate: 0.75 }))
  it('ralentit une vidéo en avance, accélère une vidéo en retard', () => {
    const ahead = correction(0.08, 1)
    const late = correction(-0.08, 1)
    expect(ahead.kind === 'rate' && ahead.rate < 1).toBe(true)
    expect(late.kind === 'rate' && late.rate > 1).toBe(true)
  })
  it('saute quand l’écart est grand', () => expect(correction(-0.5, 1)).toEqual({ kind: 'jump' }))
  it('ramène un écart de 200 ms sous 30 ms en moins de 2 s', () => {
    let e = -0.2
    for (let i = 0; i < 20; i++) { const f = correction(e, 1); if (f.kind === 'rate') e += (f.rate - 1) * 0.1 }
    expect(Math.abs(e)).toBeLessThan(0.03)
  })
})
describe('loopError', () => {
  it('mesure au plus court autour du raccord', () => {
    expect(loopError(7.9, 0.1, 8)).toBeCloseTo(-0.2)
    expect(loopError(0.1, 7.9, 8)).toBeCloseTo(0.2)
    expect(loopError(3, 2.9, 8)).toBeCloseTo(0.1)
  })
})
