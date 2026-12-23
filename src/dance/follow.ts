/** Comment garder la vidéo sur la musique, selon son écart (positif : la vidéo est en avance). Pur, testé. */
export const JUMP_SEC = 0.25
/** En dessous, l'œil ne voit pas le décalage : on laisse la vidéo tranquille. */
export const DEAD_SEC = 0.05
const CLOSE_SEC = 0.012

export type Fix = { kind: 'jump' } | { kind: 'rate'; rate: number }

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!

/**
 * Safari hésite un instant à chaque changement de vitesse, et l'heure qu'il donne tremble de quelques centièmes de seconde.
 * On juge donc sur plusieurs mesures, et on corrige rarement : une vitesse à peine différente, gardée jusqu'à ce que l'écart
 * soit refermé, puis plus rien. À appeler toutes les 100 ms environ.
 */
export class Follower {
  private seen: number[] = []
  private dir: -1 | 0 | 1 = 0
  private nudge = 0

  /** `strength` : jusqu'où pousser la vitesse, en part de l'écart. Une image sans son supporte plus qu'une vidéo qu'on entend. */
  constructor(private readonly strength: 'gentle' | 'quick' = 'gentle') {}

  /** `errorSec` en secondes d'horloge ; `rate` : la vitesse voulue sans correction. */
  step(errorSec: number, rate: number): Fix {
    this.seen = [...this.seen.slice(-6), errorSec]
    if (this.dir) {
      const now = median(this.seen.slice(-3))
      if (Math.abs(now) > JUMP_SEC) return this.jump()
      if (now * this.dir < CLOSE_SEC) { this.dir = 0; this.seen = [] }
    } else if (this.seen.length >= 3) {
      const now = median(this.seen)
      if (Math.abs(now) > JUMP_SEC) return this.jump()
      if (this.seen.length >= 5 && Math.abs(now) > DEAD_SEC) {
        this.dir = now > 0 ? 1 : -1
        this.nudge = this.strength === 'quick' ? Math.min(0.25, Math.max(0.06, Math.abs(now))) : Math.min(0.1, Math.max(0.03, Math.abs(now) / 2))
      }
    }
    return { kind: 'rate', rate: rate * (1 - this.dir * this.nudge) }
  }

  private jump(): Fix { this.reset(); return { kind: 'jump' } }
  /** Écart mesuré, une fois assez d'heures lues depuis le dernier saut. */
  drift(): number | null { return this.seen.length >= 3 ? median(this.seen) : null }
  /** Après un saut : les mesures d'avant ne valent plus rien. */
  reset(): void { this.seen = []; this.dir = 0 }
}

/** Écart entre deux positions d'une même boucle, en passant par le raccord si c'est plus court. */
export function loopError(videoSec: number, musicSec: number, lenSec: number): number {
  const d = videoSec - musicSec
  return d > lenSec / 2 ? d - lenSec : d < -lenSec / 2 ? d + lenSec : d
}
