import { Link } from 'react-router-dom'
import { useSync } from './engine'
import { spaceLevel, spaceMessage } from './limits'
import s from '../app/app.module.css'
import c from './sync.module.css'

/** Prévient avant d'atteindre la limite gratuite. Rien ne s'affiche tant qu'il y a de la place. */
export function SyncNotice() {
  const { on, used, error } = useSync()
  if (!on) return null
  const text = spaceMessage(used)
  const broken = error?.startsWith('Le code')
  if (!text && !broken) return null
  return (
    <div role={spaceLevel(used) === 'warn' ? 'status' : 'alert'} className={[c.notice, spaceLevel(used) !== 'warn' ? c.strong : ''].join(' ')}>
      <span className={s.msg}>{text ?? error}</span>
      <Link to="/reglages#synchronisation" className={c.link}>{text ? 'Voir mes vidéos en ligne' : 'Ouvrir les Réglages'}</Link>
    </div>
  )
}
