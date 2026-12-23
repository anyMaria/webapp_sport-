/** Fusion de deux listes de fiches, sans stockage ni réseau. La modification la plus récente gagne, fiche par fiche. */

export type Rec = Record<string, unknown>
/** `t` : date de la dernière modification (ms). `d` : supprimée. `r` : la fiche. */
export interface Entry { t: number; d?: 1; r?: Rec }
export interface SyncState { v: 1; records: Record<string, Entry> }

export const KEEP_DELETED_MS = 90 * 24 * 3600 * 1000

/** Écriture toujours identique pour une même fiche, quel que soit l'ordre des champs. */
export function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map((v) => stable(v ?? null)).join(',')}]`
  if (x && typeof x === 'object') return `{${Object.keys(x).filter((k) => (x as Rec)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable((x as Rec)[k])}`).join(',')}}`
  return JSON.stringify(x) ?? 'null'
}
/** Empreinte courte d'une fiche (cyrb53). */
export function hashOf(x: unknown): string {
  const s = stable(x)
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/** Vrai si `b` remplace `a`. À date égale, le résultat ne dépend pas de l'appareil qui calcule. */
function wins(b: Entry, a: Entry): boolean {
  if (b.t !== a.t) return b.t > a.t
  if (!!a.d !== !!b.d) return !!a.d // une fiche présente l'emporte sur une suppression du même instant
  return stable(b.r) > stable(a.r)
}
const same = (a: Entry | undefined, b: Entry) => !!a && a.t === b.t && !!a.d === !!b.d && stable(a.r) === stable(b.r)

/** Une même semaine ou une même séance ne donne qu'une pochette : la plus ancienne reste. */
function dropTwinStickers(records: Record<string, Entry>, now: number): void {
  const first = new Map<string, string>()
  const age = (k: string) => `${String(records[k]!.r!.unlockedAt)}|${k}`
  for (const [k, e] of Object.entries(records)) {
    if (!k.startsWith('stickerUnlocks/') || e.d || !e.r) continue
    const { reason, weekKey, sessionNo } = e.r
    if (reason !== 'week' && reason !== 'session') continue
    const pouch = reason === 'week' ? `w${String(weekKey)}` : `s${String(sessionNo)}`
    const other = first.get(pouch)
    const [keep, drop] = other === undefined ? [k, null] : age(other) <= age(k) ? [other, k] : [k, other]
    first.set(pouch, keep)
    if (drop) records[drop] = { t: Math.max(now, records[drop]!.t + 1), d: 1 }
  }
}

export interface Merged {
  /** Nouvel état commun. */
  state: SyncState
  /** Ce que cet appareil doit changer chez lui. */
  apply: Record<string, Entry>
  /** Faut-il réécrire l'état en ligne ? */
  changed: boolean
}

export function merge(local: Record<string, Entry>, remote: SyncState | null, now = Date.now()): Merged {
  const theirs = remote?.records ?? {}
  const records: Record<string, Entry> = { ...theirs }
  for (const [k, e] of Object.entries(local)) {
    const other = theirs[k]
    if (!other || wins(e, other)) records[k] = e
  }
  dropTwinStickers(records, now)
  for (const [k, e] of Object.entries(records)) if (e.d && now - e.t > KEEP_DELETED_MS) delete records[k]
  const apply: Record<string, Entry> = {}
  for (const [k, e] of Object.entries(records)) {
    if (same(local[k], e)) continue
    // Suppression d'une fiche que cet appareil n'a jamais eue : à retenir, rien à effacer.
    apply[k] = e
  }
  const changed = !remote || Object.keys(records).length !== Object.keys(theirs).length || Object.entries(records).some(([k, e]) => !same(theirs[k], e))
  return { state: { v: 1, records }, apply, changed }
}
