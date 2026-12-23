/** Forme d'onde étirée sur toute la largeur. Décorative : la position se lit ailleurs. */
export function Waveform({ peaks, className }: { peaks: number[]; className?: string }) {
  const d = peaks.map((p, i) => { const h = Math.max(0.02, p) * 48; return `M${i + 0.5} ${50 - h}V${50 + h}` }).join('')
  return (
    <svg className={className} viewBox={`0 0 ${Math.max(1, peaks.length)} 100`} preserveAspectRatio="none" aria-hidden="true">
      <path d={d} stroke="currentColor" strokeWidth={1} fill="none" />
    </svg>
  )
}
