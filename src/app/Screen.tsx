import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { IconButton } from '../ui/Button'
import { Steps, type StepNo } from './Steps'
import s from './app.module.css'

/** Cadre commun des écrans secondaires : bouton retour, titre, sous-titre, une action à droite, et les trois étapes quand l'écran en fait partie. */
export function Screen({ title, subtitle, step, back = '/', backLabel = "Retour à l'accueil", onBack, action, children }: { title: string; subtitle?: string; step?: StepNo; back?: string; backLabel?: string; onBack?: () => void; action?: ReactNode; children: ReactNode }) {
  const nav = useNavigate()
  return (
    <main className={s.screen}>
      <header className={[s.head, action ? s.headRow : ''].join(' ')}>
        <IconButton label={backLabel} onClick={onBack ?? (() => nav(back))}>
          <ChevronLeft size={24} aria-hidden="true" />
        </IconButton>
        <div>
          <h1>{title}</h1>
          {subtitle && <p className={s.sub}>{subtitle}</p>}
        </div>
        {action && <div className={s.headAction}>{action}</div>}
        {step && <div className={s.headSteps}><Steps current={step} /></div>}
      </header>
      {children}
    </main>
  )
}
