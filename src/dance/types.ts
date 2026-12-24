import type { Segment } from '../import/segments'

/** Section Danse. Tous les temps (parties, repères, prises) sont en secondes de la vidéo du professeur. Voir docs/PLAN-DANSE.md. */

export interface Choreo {
  id: string
  title: string
  teacher?: string
  createdAt: string
  lastPracticedAt?: string
  /** Chansons jouées dans le lecteur YouTube : des liens, jamais de fichier. */
  tubeSongs?: TubeSong[]
}

export interface TubeSong {
  id: string
  /** Identifiant YouTube. */
  videoId: string
  title: string
  /** Passage à répéter. Absents : la chanson entière. */
  startSec?: number
  endSec?: number
  rate?: number
}

export interface DanceVideo {
  id: string
  choreoId: string
  title: string
  durationSec: number
  width: number
  height: number
  opfsPath: string
  sizeBytes: number
  mime: string
  thumbId?: string
  /** Affichage retourné, mémorisé par vidéo. Le fichier n'est jamais modifié. */
  mirrored: boolean
  /** Découpage complet, passages retirés compris. Les parties en sont tirées. */
  draftSegs?: Segment[]
  trackId?: string
  /** Instant de la musique = instant de la vidéo + décalage. */
  musicOffsetSec?: number
  /** `firstOneSec` : premier « 1 », en temps de la vidéo. */
  beat?: { bpm: number; firstOneSec: number }
  createdAt: string
}

export type Level = 'new' | 'learning' | 'known'

export interface DancePart {
  id: string
  choreoId: string
  videoId: string
  name: string
  order: number
  startSec: number
  endSec: number
  note?: string
  clipId?: string
  level: Level
  bestRate?: number
}

export interface Track {
  id: string
  /** Une musique appartient à une choré, comme ses vidéos. */
  choreoId: string
  title: string
  durationSec: number
  opfsPath: string
  sizeBytes: number
  mime: string
  /** Forme d'onde, de 0 à 1, calculée une fois à l'import. */
  peaks: number[]
  /** Découpage complet, passages retirés compris. Les extraits en sont tirés. */
  draftSegs?: Segment[]
  createdAt: string
}

export interface MusicClip {
  id: string
  choreoId: string
  trackId: string
  name: string
  startSec: number
  endSec: number
}

export interface Take {
  id: string
  choreoId: string
  videoId: string
  partIds: string[]
  /** Nom choisi par l'utilisatrice ; sans lui, celui des parties filmées. */
  title?: string
  opfsPath: string
  sizeBytes: number
  mime: string
  durationSec: number
  /** Où en était la vidéo du professeur au début de la prise, et à quelle vitesse. */
  refStartSec: number
  rate: number
  /** De combien l'image filmée est en retard, réglable à la comparaison. */
  delaySec: number
  /** Départ calculé avec la durée réelle du fichier. */
  timed?: boolean
  favorite: boolean
  createdAt: string
}

export interface Mark {
  id: string
  choreoId: string
  videoId: string
  partId?: string
  takeId?: string
  refSec: number
  kind: 'arms' | 'legs' | 'timing' | 'direction' | 'memory' | 'energy' | 'other'
  note?: string
  state: 'open' | 'fixed'
  createdAt: string
  fixedAt?: string
}

export interface PracticeLog {
  id: string
  choreoId: string
  startedAt: string
  activeSec: number
  loops: number
}
