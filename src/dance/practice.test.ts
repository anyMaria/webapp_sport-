import { describe, expect, it } from 'vitest'
import { canStep, fromOffset, initPractice, loopsToClimb, practice, rangesOf, toOffset, totalSec, type PracticeEvent, type PracticePart, type PracticeState } from './practice'

const part = (id: string, startSec: number, endSec: number, videoId = 'v1'): PracticePart => ({ id, name: id, videoId, startSec, endSec })
// Trou de 5 s entre b et c (passage retiré), puis une partie d'une autre vidéo.
const parts = [part('a', 0, 10), part('b', 10, 20), part('c', 25, 30), part('d', 0, 8, 'v2')]
const run = (s: PracticeState, ...ev: PracticeEvent[]) => ev.reduce(practice, s)
const start = { type: 'START' } as const
const loop: PracticeEvent[] = [{ type: 'LOOP_END' }, { type: 'GAP_DONE' }]

describe('mélanger', () => {
  it('change de partie à chaque boucle, sans quitter la vidéo ni remettre le compteur à zéro', () => {
    let s = run(initPractice(parts), { type: 'SET_SHUFFLE', on: true }, start, { type: 'GAP_DONE' })
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const before = s.index
      s = run(s, ...loop)
      expect(s.index).not.toBe(before)
      seen.add(s.parts[s.index]!.id)
    }
    expect([...seen].sort()).toEqual(['a', 'b', 'c'])
    expect(s.loops).toBe(40)
  })
  it('ne se combine pas avec « Enchaîner »', () => {
    const s = run(initPractice(parts, 'b'), { type: 'SET_CHAIN', on: true }, { type: 'SET_SHUFFLE', on: true })
    expect(s).toMatchObject({ chain: false, shuffle: true })
    expect(run(s, { type: 'SET_CHAIN', on: true })).toMatchObject({ chain: true, shuffle: false })
  })
})

describe('répétition', () => {
  it('décompte, lecture, puis boucle sans fin', () => {
    let s = run(initPractice(parts), start)
    expect(s.status).toBe('gap')
    s = run(s, { type: 'GAP_DONE' })
    expect(s.status).toBe('playing')
    const before = s.run
    s = run(s, { type: 'LOOP_END' })
    expect(s).toMatchObject({ status: 'gap', loops: 1, run: before + 1 })
  })

  it('sans pause entre les boucles, repart tout de suite', () => {
    const s = run(initPractice(parts), { type: 'SET_GAP', gapSec: 0 }, start, { type: 'LOOP_END' })
    expect(s).toMatchObject({ status: 'playing', loops: 1 })
  })

  it('reprend là où la pause a eu lieu, sans revenir au début', () => {
    const playing = run(initPractice(parts), start, { type: 'GAP_DONE' })
    const s = run(playing, { type: 'PAUSE' }, { type: 'RESUME' })
    expect(s).toMatchObject({ status: 'playing', run: playing.run })
    expect(run(initPractice(parts), start, { type: 'PAUSE' }, { type: 'RESUME' }).status).toBe('gap')
  })

  it('ouvre sur la partie demandée, ou la première si elle n’existe plus', () => {
    expect(initPractice(parts, 'c').index).toBe(2)
    expect(initPractice(parts, 'disparue').index).toBe(0)
  })

  it('recouper la chanson pendant l’écoute garde le choix en cours et repart sur le nouveau passage', () => {
    const s = run(initPractice(parts.slice(0, 1), null, 'music'), start)
    const cut = [{ ...parts[0]!, startSec: 2 }]
    const next = practice(s, { type: 'SET_PARTS', parts: cut })
    expect(next).toMatchObject({ status: 'playing', picked: [parts[0]!.id], run: s.run + 1 })
    expect(rangesOf(next)).toEqual([{ startSec: 2, endSec: parts[0]!.endSec }])
    expect(practice(next, { type: 'SET_PARTS', parts: [...cut] })).toBe(next)
    // La partie choisie a disparu : la première prend sa place.
    expect(practice(run(initPractice(parts, 'c', 'music')), { type: 'SET_PARTS', parts: parts.slice(0, 2) }).picked).toEqual([parts[0]!.id])
  })

  it('changer de partie : s’arrête aux extrémités, continue si on répétait', () => {
    expect(run(initPractice(parts), { type: 'PREV_PART' }).index).toBe(0)
    expect(run(initPractice(parts, 'd'), { type: 'NEXT_PART' }).index).toBe(3)
    expect(run(initPractice(parts), { type: 'NEXT_PART' })).toMatchObject({ index: 1, status: 'ready' })
    expect(run(initPractice(parts), start, ...loop, { type: 'NEXT_PART' })).toMatchObject({ index: 1, status: 'gap', loops: 0 })
  })

  it('vitesse qui monte : 50, 75, 100 %, trois boucles chacune, puis reste à 100 %', () => {
    let s = run(initPractice(parts), { type: 'SET_CLIMB', on: true }, start, { type: 'GAP_DONE' })
    const seen: number[] = []
    for (let i = 0; i < 9; i++) { seen.push(s.rate); s = run(s, ...loop) }
    expect(seen).toEqual([0.5, 0.5, 0.5, 0.75, 0.75, 0.75, 1, 1, 1])
    expect(s.rate).toBe(1)
    expect(loopsToClimb(s)).toBeNull()
  })

  it('un dernier palier incomplet s’arrête à la vitesse d’arrivée', () => {
    const s = run(initPractice(parts), { type: 'SET_GAP', gapSec: 0 }, { type: 'SET_CLIMB', on: true, climb: { from: 60, to: 90, step: 25, loops: 1 } }, start, { type: 'LOOP_END' }, { type: 'LOOP_END' })
    expect(s.rate).toBe(0.9)
  })

  it('choisir une vitesse à la main arrête la montée', () => {
    expect(run(initPractice(parts), { type: 'SET_CLIMB', on: true }, { type: 'SET_RATE', rate: 0.6 })).toMatchObject({ rate: 0.6, climbOn: false })
  })

  it('enchaîner : 1, puis 1 + 2, puis 1 + 2 + 3 en sautant le passage retiré', () => {
    let s = run(initPractice(parts), { type: 'SET_CHAIN', on: true })
    expect(rangesOf(s)).toEqual([{ startSec: 0, endSec: 10 }])
    s = run(s, { type: 'STEP_OK' })
    expect(rangesOf(s)).toEqual([{ startSec: 0, endSec: 20 }])
    s = run(s, { type: 'STEP_OK' })
    expect(rangesOf(s)).toEqual([{ startSec: 0, endSec: 20 }, { startSec: 25, endSec: 30 }])
    // La suivante est dans une autre vidéo : on ne l'enchaîne pas.
    expect(canStep(s)).toBe(false)
    expect(run(s, { type: 'STEP_OK' })).toBe(s)
  })

  it('activer « Enchaîner » sur la partie 2 donne 1 + 2', () => {
    expect(rangesOf(run(initPractice(parts, 'b'), { type: 'SET_CHAIN', on: true }))).toEqual([{ startSec: 0, endSec: 20 }])
  })

  it('musique seule : on choisit librement les parties, il en reste toujours une', () => {
    let s = initPractice(parts, 'b', 'music')
    expect(s).toMatchObject({ picked: ['b'], gapSec: 0 })
    s = run(s, { type: 'PICK', ids: ['c', 'a'] })
    expect(rangesOf(s)).toEqual([{ startSec: 0, endSec: 10 }, { startSec: 25, endSec: 30 }])
    expect(run(s, { type: 'PICK', ids: [] })).toBe(s)
    expect(run(s, { type: 'NEXT_PART' })).toMatchObject({ picked: ['b'], index: 1 })
  })

  it('position dans l’extrait et instant de la vidéo se correspondent', () => {
    const ranges = [{ startSec: 0, endSec: 20 }, { startSec: 25, endSec: 30 }]
    expect(totalSec(ranges)).toBe(25)
    for (const o of [0, 5, 19.9, 20, 24]) {
      const { t } = fromOffset(ranges, o)
      expect(toOffset(ranges, t)).toBeCloseTo(o)
    }
    expect(fromOffset(ranges, 22)).toEqual({ index: 1, t: 27 })
    expect(fromOffset(ranges, 99)).toEqual({ index: 1, t: 30 })
  })
})
