import { AFTER, BEFORE, keptSegments, MIN_SEGMENT_SEC, renumber, segId, wholeVideo, type Segment } from '../import/segments'

const PREFIX = 'Partie'
const round = (n: number) => Math.round(n * 100) / 100

/** Passage gardé, du début de la première partie gardée à la fin de la dernière. */
export function keptRange(segs: Segment[]): { startSec: number; endSec: number } | null {
  const kept = keptSegments(segs)
  return kept.length ? { startSec: kept[0]!.startSec, endSec: kept[kept.length - 1]!.endSec } : null
}

/**
 * « Commence ici » et « Finit ici » : ce qui dépasse est retiré, les coupes déjà faites à l'intérieur restent.
 * Un début posé après la fin gardée repousse la fin au bout de la chanson, et l'inverse.
 */
export function cropAt(segs: Segment[], edge: 'start' | 'end', t: number, durationSec: number): Segment[] {
  const total = round(durationSec)
  const old = keptRange(segs) ?? { startSec: 0, endSec: total }
  let a = edge === 'start' ? round(t) : old.startSec
  let b = edge === 'end' ? round(t) : old.endSec
  // Moins d'une seconde au bord : autant garder le bord. Et il reste toujours au moins 1 s.
  if (edge === 'start') { a = Math.min(a, total - MIN_SEGMENT_SEC); if (b - a < MIN_SEGMENT_SEC) b = total }
  else { b = Math.max(b, MIN_SEGMENT_SEC); if (b - a < MIN_SEGMENT_SEC) a = 0 }
  if (a < MIN_SEGMENT_SEC) a = 0
  if (total - b < MIN_SEGMENT_SEC) b = total

  const inside = segs
    .filter((x) => x.endSec > old.startSec && x.startSec < old.endSec)
    .map((x) => ({ ...x, startSec: Math.max(a, x.startSec), endSec: Math.min(b, x.endSec) }))
    .filter((x) => x.endSec - x.startSec >= MIN_SEGMENT_SEC)
  // Le passage commence et finit sur une partie gardée.
  while (inside[0]?.kept === false) inside.shift()
  while (inside[inside.length - 1]?.kept === false) inside.pop()
  if (!inside.length) inside.push(...wholeVideo(total, `${PREFIX} 1`))
  inside[0]!.startSec = a
  inside[inside.length - 1]!.endSec = b

  const out = (name: string, startSec: number, endSec: number): Segment => ({ id: segId(), startSec, endSec, name, cue: '', tags: [], kept: false })
  return renumber([...(a > 0 ? [out(BEFORE, 0, a)] : []), ...inside, ...(b < total ? [out(AFTER, b, total)] : [])], PREFIX)
}
