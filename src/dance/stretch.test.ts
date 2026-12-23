import { describe, expect, it } from 'vitest'
import { softenEdges, stretch } from './stretch'

const SR = 22050
const sine = (hz: number, sec: number) => Float32Array.from({ length: SR * sec }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / SR))
/** Fréquence mesurée par les passages à zéro, hors bords. */
const pitch = (x: Float32Array) => {
  let n = 0
  const a = Math.round(x.length * 0.1)
  const b = Math.round(x.length * 0.9)
  for (let i = a; i < b; i++) if (x[i - 1]! < 0 && x[i]! >= 0) n++
  return (n * SR) / (b - a)
}

describe('stretch', () => {
  for (const rate of [0.5, 0.75, 1.25]) {
    it(`à ${rate}x : la durée change, pas la hauteur ni le volume`, () => {
      const [out] = stretch([sine(440, 2)], SR, rate)
      expect(out!.length).toBe(Math.round((SR * 2) / rate))
      expect(Math.abs(pitch(out!) - 440)).toBeLessThan(6)
      const mid = out!.slice(Math.round(out!.length * 0.2), Math.round(out!.length * 0.8))
      const peak = mid.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
      expect(peak).toBeGreaterThan(0.45)
      expect(peak).toBeLessThan(0.56)
    })
  }
  it('place un clic au bon moment (à 40 ms près)', () => {
    const x = new Float32Array(SR * 2)
    x.fill(1, SR, SR + 40)
    const [out] = stretch([x], SR, 0.5)
    const at = out!.reduce((m, v, i) => (Math.abs(v) > Math.abs(out![m]!) ? i : m), 0) / SR
    expect(Math.abs(at - 2)).toBeLessThan(0.04)
  })
  it('à 1x : son identique, original intact', () => {
    const x = sine(300, 1)
    const [out] = stretch([x], SR, 1)
    expect(out).toEqual(x)
    expect(out).not.toBe(x)
  })
  it('les bords finissent à zéro', () => {
    const x = new Float32Array(SR).fill(1)
    softenEdges([x], SR)
    expect(x[0]).toBe(0)
    expect(x[SR - 1]).toBe(0)
    expect(x[SR >> 1]).toBe(1)
  })
})
