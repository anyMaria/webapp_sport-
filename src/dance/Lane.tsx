import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LEVEL_RATE } from './sound'
import c from './dance.module.css'

export interface Block { name: string; startSec: number; endSec: number }

/**
 * Une bande de son qui glisse sous un repère fixe, au milieu, comme dans une app de montage.
 * `startSec` et `durationSec` disent où elle se trouve dans le temps de la vidéo ; `center` est l'instant sous le repère.
 */
export function Lane({ label, levels, startSec, durationSec, center, pps, blocks, accent, onDrag, onDrop, onStep }: {
  label: string
  levels: Float32Array | null
  startSec: number
  durationSec: number
  center: number
  /** Pixels par seconde. */
  pps: number
  blocks?: Block[]
  accent?: boolean
  /** Glissement, en secondes depuis le début du geste. */
  onDrag: (sec: number) => void
  onDrop: () => void
  onStep: (dir: 1 | -1) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const from = useRef<number | null>(null)

  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const el = canvas.current
    const g = el?.getContext('2d')
    if (!el || !g || !width) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const h = el.clientHeight
    el.width = width * dpr
    el.height = h * dpr
    g.scale(dpr, dpr)
    const css = getComputedStyle(el)
    const color = (name: string) => css.getPropertyValue(name)
    const x = (t: number) => width / 2 + (t - center) * pps
    const left = x(startSec)
    const right = x(startSec + durationSec)
    g.fillStyle = color(accent ? '--track-bg' : '--surface-2')
    g.beginPath()
    g.roundRect(left, 2, right - left, h - 4, 10)
    g.fill()
    if (levels) {
      g.fillStyle = color(accent ? '--effort' : '--text-muted')
      const bar = 3
      for (let px = Math.max(0, Math.floor(left / bar) * bar); px < Math.min(width, right); px += bar) {
        const a = Math.floor(((px - left) / pps) * LEVEL_RATE)
        const b = Math.max(a + 1, Math.floor(((px + bar - left) / pps) * LEVEL_RATE))
        let top = 0
        for (let i = Math.max(0, a); i < Math.min(levels.length, b); i++) top = Math.max(top, levels[i]!)
        const half = Math.max(1, top * (h / 2 - 8))
        g.fillRect(px, h / 2 - half, 2, half * 2)
      }
    }
    g.font = `600 14px ${css.fontFamily}`
    for (const b of blocks ?? []) {
      const at = x(b.startSec)
      if (at > width || x(b.endSec) < 0) continue
      g.fillStyle = color('--text')
      g.fillRect(at, 2, 2, h - 4)
      const text = b.name
      const w = g.measureText(text).width
      if (x(b.endSec) - at > w + 20) {
        g.fillStyle = color('--bg-deep')
        g.fillRect(Math.max(4, at + 6), 6, w + 10, 22)
        g.fillStyle = color('--text')
        g.fillText(text, Math.max(4, at + 6) + 5, 22)
      }
    }
  }, [levels, startSec, durationSec, center, pps, blocks, accent, width])

  return (
    <div className={c.laneBox}>
      <span className={c.laneName}>{label}</span>
      <canvas
        ref={canvas}
        className={c.lane}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuenow={Math.round((accent ? startSec : center) * 100) / 100}
        onPointerDown={(e) => { from.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={(e) => { if (from.current !== null) onDrag((e.clientX - from.current) / pps) }}
        onPointerUp={() => { if (from.current !== null) { from.current = null; onDrop() } }}
        onPointerCancel={() => { if (from.current !== null) { from.current = null; onDrop() } }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          onStep(e.key === 'ArrowRight' ? 1 : -1)
        }}
      />
    </div>
  )
}
