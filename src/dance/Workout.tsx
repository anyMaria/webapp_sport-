import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Pause, Play, Sticker, X } from 'lucide-react'
import { db, loadSettings } from '../data/db'
import { formatTime } from '../import/segments'
import { PouchReveal } from '../stickers/PouchReveal'
import { markRevealed } from '../stickers/sync'
import { Button, IconButton } from '../ui/Button'
import { pauseClock, pausePlayers, signClock, startClock, tickClock, useDanceClock, useDanceToday } from './clock'
import { DANCE_GOAL_SEC } from './log'
import s from '../app/app.module.css'
import c from './dance.module.css'

const GOAL_MIN = DANCE_GOAL_SEC / 60

function Ring({ sec, done }: { sec: number; done: boolean }) {
  const len = 2 * Math.PI * 17
  return (
    <svg className={c.ring} viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="17" className={c.ringBack} />
      <circle cx="20" cy="20" r="17" className={c.ringFill} strokeDasharray={`${Math.min(1, done ? 1 : sec / DANCE_GOAL_SEC) * len} ${len}`} />
    </svg>
  )
}

/** Ouvre la plus ancienne pochette en attente. */
function PouchButton({ onOpened }: { onOpened?: () => void }) {
  const [open, setOpen] = useState(false)
  const data = useLiveQuery(async () => ({ pouch: (await db.stickerUnlocks.toArray()).filter((u) => !u.revealed).sort((a, b) => a.unlockedAt.localeCompare(b.unlockedAt))[0], volume: (await loadSettings()).beepVolume }), [])
  if (!data?.pouch) return null
  const { pouch, volume } = data
  return (
    <>
      <Button variant="primary" onClick={() => { pausePlayers(); setOpen(true) }}><Sticker size={20} aria-hidden="true" />Ouvrir ma pochette</Button>
      {open && createPortal(<PouchReveal stickerId={pouch.stickerId} message="Séance de danse faite." volume={volume} onDone={(opened) => { setOpen(false); if (opened) { void markRevealed(pouch.stickerId); onOpened?.() } }} />, document.body)}
    </>
  )
}

/** Séance de danse du jour : on la commence ici, ou elle se lance toute seule à la première lecture. */
export function WorkoutCard({ choreoId }: { choreoId?: string }) {
  const { sec, on, counted } = useDanceToday()
  return (
    <section className={c.today} aria-label="Séance de danse du jour">
      <span className={c.workout}>
        <span className={c.ringBox}><Ring sec={sec} done={counted} />{counted && <Check size={20} strokeWidth={3} aria-hidden="true" />}</span>
        <span className={c.partText}>
          <strong>{counted ? `Séance de danse faite · ${Math.floor(sec / 60)} min` : on || sec ? `${formatTime(sec)} sur ${GOAL_MIN} min` : 'Séance de danse'}</strong>
          <span className={c.meta}>{counted ? 'Elle compte dans ta semaine.' : `Danse ${GOAL_MIN} minutes dans la journée : ça compte comme une séance, avec sa pochette.`}</span>
        </span>
      </span>
      <span className={s.actions}>
        {counted && <PouchButton />}
        {on
          ? <Button onClick={pauseClock}><Pause size={20} aria-hidden="true" />Pause</Button>
          : <Button onClick={() => startClock(choreoId)}><Play size={20} aria-hidden="true" />{counted ? 'Continuer' : sec ? 'Reprendre ma séance' : 'Commencer ma séance'}</Button>}
      </span>
    </section>
  )
}

/** Le chrono en petit, sur les écrans où l'on danse. */
export function WorkoutChip({ choreoId }: { choreoId: string }) {
  const { sec, on, counted } = useDanceToday()
  const text = counted ? `${Math.floor(sec / 60)} min` : formatTime(sec)
  return (
    <button type="button" className={c.chip} aria-label={`Séance de danse : ${text}${counted ? ', comptée' : ` sur ${GOAL_MIN} minutes`}. ${on ? 'Mettre le chrono en pause' : 'Lancer le chrono'}`} onClick={() => (on ? pauseClock() : startClock(choreoId))}>
      <span className={c.ringBox}><Ring sec={sec} done={counted} />{counted ? <Check size={18} strokeWidth={3} aria-hidden="true" /> : on ? <Pause size={14} fill="currentColor" aria-hidden="true" /> : <Play size={14} fill="currentColor" aria-hidden="true" />}</span>
      {text}
    </button>
  )
}

/** Fait tourner le chrono dans toute la section Danse, et annonce les dix minutes sans couper ce qui joue. */
export function DanceWorkout() {
  const { pathname } = useLocation()
  const inside = /^\/danse(\/|$)/.test(pathname)
  const dancing = inside && !/^\/danse\/(decoupage|musique|caler)\//.test(pathname)
  const { on, reached } = useDanceClock()
  useEffect(() => { if (!inside) pauseClock() }, [inside])
  useEffect(() => {
    if (!on) return
    const id = window.setInterval(() => tickClock(dancing), 1000)
    const onHide = () => { if (document.visibilityState === 'hidden') pauseClock() }
    window.addEventListener('pointerdown', signClock)
    window.addEventListener('keydown', signClock)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('pointerdown', signClock)
      window.removeEventListener('keydown', signClock)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [on, dancing])
  if (!inside || !reached) return null
  const close = () => useDanceClock.setState({ reached: false })
  return (
    <div className={[c.reached, /^\/danse\/youtube\//.test(pathname) ? c.reachedAside : ''].join(' ')} role="status">
      <span className={c.partText}><strong>{GOAL_MIN} minutes de danse</strong><span className={c.meta}>Ta séance est faite, elle compte dans ta semaine.</span></span>
      <PouchButton onOpened={close} />
      <IconButton label="Fermer" onClick={close}><X size={20} aria-hidden="true" /></IconButton>
    </div>
  )
}
