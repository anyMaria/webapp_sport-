import { describe, expect, it } from 'vitest'
import { Follower, loopError } from './follow'

/** Fait suivre la vidéo pendant `sec` secondes ; `noise` : tremblement des horloges. */
function simulate(start: number, sec: number, noise = 0, base = 1) {
  const f = new Follower()
  let e = start
  let rate = base
  let changes = 0
  let jumps = 0
  let seed = 7
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5 }
  for (let i = 0; i < sec * 10; i++) {
    const fix = f.step(e + rnd() * noise, base)
    if (fix.kind === 'jump') { jumps++; e = 0; continue }
    if (Math.abs(fix.rate - rate) > 0.001) { rate = fix.rate; changes++ }
    e += (rate / base - 1) * 0.1
  }
  return { e, changes, jumps, rate }
}

describe('Follower', () => {
  it('laisse tranquille une vidéo calée, même si les horloges tremblent', () => expect(simulate(0.01, 60, 0.07)).toMatchObject({ changes: 0, jumps: 0, rate: 1 }))
  it.each([0.2, -0.2, 0.08, -0.08])('referme un écart de %s s en une seule correction', (start) => {
    const r = simulate(start, 6)
    expect(Math.abs(r.e)).toBeLessThan(0.03)
    expect(r).toMatchObject({ changes: 2, jumps: 0, rate: 1 })
  })
  it('garde la vitesse choisie', () => expect(simulate(0.1, 6, 0.04, 0.5).rate).toBe(0.5))
  it('saute une seule fois quand l’écart est grand', () => expect(simulate(-0.6, 10)).toMatchObject({ jumps: 1, changes: 0 }))
})
describe('loopError', () => {
  it('mesure au plus court autour du raccord', () => {
    expect(loopError(7.9, 0.1, 8)).toBeCloseTo(-0.2)
    expect(loopError(0.1, 7.9, 8)).toBeCloseTo(0.2)
    expect(loopError(3, 2.9, 8)).toBeCloseTo(0.1)
  })
})
