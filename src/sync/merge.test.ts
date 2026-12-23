import { describe, expect, it } from 'vitest'
import { hashOf, KEEP_DELETED_MS, merge, type Entry, type SyncState } from './merge'
import { canUpload, spaceLevel, spaceMessage, usedText } from './limits'

const NOW = 1_800_000_000_000
const rec = (t: number, r: Record<string, unknown>): Entry => ({ t, r })
const st = (records: Record<string, Entry>): SyncState => ({ v: 1, records })

describe('fusion', () => {
  it('garde les ajouts des deux appareils', () => {
    const m = merge({ 'a/1': rec(NOW, { n: 1 }) }, st({ 'a/2': rec(NOW, { n: 2 }) }), NOW)
    expect(Object.keys(m.state.records).sort()).toEqual(['a/1', 'a/2'])
    expect(Object.keys(m.apply)).toEqual(['a/2'])
    expect(m.changed).toBe(true)
  })
  it('la modification la plus récente gagne, dans les deux sens', () => {
    const old = rec(NOW - 5, { n: 'vieux' })
    const recent = rec(NOW, { n: 'neuf' })
    const a = merge({ k: old }, st({ k: recent }), NOW)
    expect(a).toMatchObject({ apply: { k: recent }, changed: false })
    const b = merge({ k: recent }, st({ k: old }), NOW)
    expect(b).toMatchObject({ apply: {}, changed: true })
    expect(b.state).toEqual(a.state)
  })
  it('à date égale, tous les appareils arrivent au même résultat', () => {
    const x = rec(NOW, { n: 'x' })
    const y = rec(NOW, { n: 'y' })
    expect(merge({ k: x }, st({ k: y }), NOW).state).toEqual(merge({ k: y }, st({ k: x }), NOW).state)
  })
  it('une suppression passe, sauf si la fiche a changé après', () => {
    expect(merge({ k: rec(NOW - 5, {}) }, st({ k: { t: NOW, d: 1 } }), NOW).apply).toEqual({ k: { t: NOW, d: 1 } })
    expect(merge({ k: rec(NOW + 5, { n: 1 }) }, st({ k: { t: NOW, d: 1 } }), NOW).state.records.k).toEqual(rec(NOW + 5, { n: 1 }))
  })
  it('oublie une suppression après 90 jours', () => {
    const m = merge({}, st({ k: { t: NOW - KEEP_DELETED_MS - 1, d: 1 }, l: { t: NOW - 1000, d: 1 } }), NOW)
    expect(Object.keys(m.state.records)).toEqual(['l'])
  })
  it('ne réécrit rien quand tout est pareil, même si l’ordre des champs change', () => {
    const m = merge({ k: rec(NOW, { a: 1, b: undefined, c: [1, { z: 1, y: 2 }] }) }, st({ k: rec(NOW, { c: [1, { y: 2, z: 1 }], a: 1 }) }), NOW)
    expect(m.changed).toBe(false)
    expect(m.apply).toEqual({})
    expect(hashOf({ a: 1, b: 2 })).toBe(hashOf({ b: 2, a: 1 }))
  })
  it('une même semaine ne donne qu’une pochette : la plus ancienne', () => {
    const s = (id: string, unlockedAt: string) => ({ [`stickerUnlocks/${id}`]: rec(NOW, { stickerId: id, reason: 'week', weekKey: '2026-W50', unlockedAt }) })
    const m = merge(s('b', '2026-12-10'), st(s('a', '2026-12-12')), NOW)
    expect(m.state.records['stickerUnlocks/b']!.d).toBeUndefined()
    expect(m.state.records['stickerUnlocks/a']!.d).toBe(1)
    const other = merge(s('a', '2026-12-12'), st(s('b', '2026-12-10')), NOW)
    expect(other.apply['stickerUnlocks/a']!.d).toBe(1)
  })
})

describe('place en ligne', () => {
  it('prévient à 7 Go, alerte à 8,5 Go, s’arrête à 9 Go', () => {
    expect([6.99e9, 7e9, 8.49e9, 8.5e9, 8.99e9, 9e9].map(spaceLevel)).toEqual(['ok', 'warn', 'warn', 'alert', 'alert', 'full'])
    expect(canUpload(8.5e9, 0.5e9)).toBe(true)
    expect(canUpload(8.5e9, 0.6e9)).toBe(false)
    expect(spaceMessage(3e9)).toBeNull()
    expect(spaceMessage(7e9)).toContain('Il reste 3 Go')
    expect(spaceMessage(9.1e9)).toContain("ne s'envoient plus")
    expect(usedText(3.2e9)).toBe('3,2 Go sur 10 Go gratuits')
  })
})
