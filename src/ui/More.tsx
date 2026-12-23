import type { ReactNode } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import s from './ui.module.css'

/** Ce qui sert de temps en temps, rangé derrière un bouton. */
export function More({ label = 'Plus de réglages', children }: { label?: string; children: ReactNode }) {
  return (
    <details className={s.more}>
      <summary><SlidersHorizontal size={20} aria-hidden="true" /><span>{label}</span><ChevronDown size={20} className={s.moreArrow} aria-hidden="true" /></summary>
      <div className={s.moreBody}>{children}</div>
    </details>
  )
}
