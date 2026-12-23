import { fromOffset, totalSec, type Range } from './practice'

/** La chanson entière en `n` barres : la plus forte de chaque tranche, ramenée entre 0 et 1. */
export function songBars(peaks: number[], n: number): number[] {
  const out = Array.from({ length: n }, (_, i) => Math.max(0, ...peaks.slice(Math.floor((i / n) * peaks.length), Math.max(Math.floor((i / n) * peaks.length) + 1, Math.floor(((i + 1) / n) * peaks.length)))))
  const top = Math.max(0.01, ...out)
  return out.map((v) => v / top)
}

/** Les passages joués, mis bout à bout, en `n` barres. Ce qui dépasse de la chanson est plat. */
export function barsOf(peaks: number[], durationSec: number, ranges: Range[], n: number): number[] {
  const total = totalSec(ranges)
  const out = Array.from({ length: n }, (_, i) => peaks[Math.floor((fromOffset(ranges, ((i + 0.5) / n) * total).t / durationSec) * peaks.length)] ?? 0)
  const top = Math.max(0.01, ...out)
  return out.map((v) => v / top)
}
