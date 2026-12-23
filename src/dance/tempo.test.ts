import { describe, expect, it } from 'vitest'
import { beatAt, countOf, nearestOne, periodOf, scaleTempo, shiftOne, tapTempo, timeOfBeat } from './tempo'

const jitter = [0.02, -0.03, 0.01, 0.03, -0.02, 0, 0.025, -0.01, 0.015, -0.025, 0.01, -0.015]
const taps = (bpm: number, start: number, n = 12) => Array.from({ length: n }, (_, i) => start + (i * 60) / bpm + jitter[i % jitter.length]!)

describe('comptes de 1 à 8', () => {
  it('trouve le tempo malgré des touches irrégulières', () => {
    const b = tapTempo(taps(120, 9))!
    expect(b.bpm).toBeCloseTo(120, 0)
    // 9 s = 18 temps : le « 1 » retombe à 1 s.
    expect(Math.abs(b.firstOneSec - 1)).toBeLessThan(0.03)
  })
  it('supporte une touche oubliée', () => {
    const t = taps(100, 0.5)
    t.splice(5, 1)
    expect(tapTempo(t)!.bpm).toBeCloseTo(100, 0)
  })
  it('refuse moins de 8 touches, ou un rythme impossible', () => {
    expect(tapTempo(taps(120, 0, 7))).toBeNull()
    expect(tapTempo(taps(20, 0))).toBeNull()
  })
  it('reste juste pendant 30 s', () => {
    const b = tapTempo(taps(120, 9))!
    expect(Math.abs(timeOfBeat(b, 60) - (timeOfBeat({ bpm: 120, firstOneSec: 1 }, 60)))).toBeLessThan(0.15)
  })
  it('compte de 1 à 8, aussi avant le premier « 1 »', () => {
    const b = { bpm: 120, firstOneSec: 1 }
    expect([1, 1.5, 4.5, 5, 0.5, 0].map((t) => countOf(beatAt(b, t)))).toEqual([1, 2, 8, 1, 8, 7])
  })
  it('déplace le 1, change l’allure et trouve le 1 le plus proche', () => {
    const b = { bpm: 120, firstOneSec: 1 }
    expect(shiftOne(b, 1).firstOneSec).toBeCloseTo(1.5)
    expect(shiftOne(b, -3).firstOneSec).toBeCloseTo(3.5)
    expect(periodOf(scaleTempo(b, 2))).toBeCloseTo(0.25)
    expect(nearestOne(b, 6.8)).toBeCloseTo(5)
    expect(nearestOne(b, 7.2)).toBeCloseTo(9)
  })
})
