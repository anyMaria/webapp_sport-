import Dexie, { type EntityTable } from 'dexie'
import type {
  Activity,
  Exercise,
  JokerUse,
  SessionLog,
  Settings,
  StickerUnlock,
  Thumb,
  VideoSource,
  Workout,
} from './types'
import type { Choreo, DancePart, DanceVideo, Mark, MusicClip, PracticeLog, Take, Track } from '../dance/types'
import type { SyncConfig } from '../sync/engine'
import type { SyncMeta } from '../sync/records'
import { DEFAULT_SETTINGS } from './settings'

export type SettingsRow = Settings & { id: 'main' }

export class AppDB extends Dexie {
  sources!: EntityTable<VideoSource, 'id'>
  exercises!: EntityTable<Exercise, 'id'>
  workouts!: EntityTable<Workout, 'id'>
  sessionLogs!: EntityTable<SessionLog, 'id'>
  stickerUnlocks!: EntityTable<StickerUnlock, 'stickerId'>
  jokerUses!: EntityTable<JokerUse, 'monthKey'>
  settings!: EntityTable<SettingsRow, 'id'>
  thumbs!: EntityTable<Thumb, 'id'>
  activities!: EntityTable<Activity, 'id'>
  choreos!: EntityTable<Choreo, 'id'>
  danceVideos!: EntityTable<DanceVideo, 'id'>
  danceParts!: EntityTable<DancePart, 'id'>
  tracks!: EntityTable<Track, 'id'>
  musicClips!: EntityTable<MusicClip, 'id'>
  takes!: EntityTable<Take, 'id'>
  marks!: EntityTable<Mark, 'id'>
  practiceLogs!: EntityTable<PracticeLog, 'id'>
  /** Synchronisation : propres à cet appareil, jamais sauvegardées ni envoyées. */
  syncMeta!: EntityTable<SyncMeta, 'key'>
  syncConfig!: EntityTable<SyncConfig, 'id'>

  constructor(name = 'webapp-sport') {
    super(name)
    this.version(1).stores({
      sources: 'id, kind, createdAt',
      exercises: 'id, sourceId, createdAt',
      workouts: 'id, updatedAt',
      sessionLogs: 'id, workoutId, startedAt',
      stickerUnlocks: 'stickerId, weekKey',
      jokerUses: 'monthKey',
      settings: 'id',
      thumbs: 'id',
    })
    this.version(2).stores({ activities: 'id, date' })
    // Section Danse : tables ajoutées, aucune table existante modifiée.
    this.version(3).stores({
      choreos: 'id, createdAt',
      danceVideos: 'id, choreoId',
      danceParts: 'id, choreoId, videoId',
      tracks: 'id',
      musicClips: 'id, choreoId, trackId',
      takes: 'id, choreoId, videoId',
      marks: 'id, choreoId, videoId, state',
      practiceLogs: 'id, choreoId, startedAt',
    })
    this.version(4).stores({ syncMeta: 'key', syncConfig: 'id' })
  }
}

export const db = new AppDB()

export async function loadSettings(d: AppDB = db): Promise<Settings> {
  const row = await d.settings.get('main')
  // Fusion avec les valeurs par défaut : un réglage ajouté plus tard ne casse pas une ancienne base.
  const { id: _id, ...rest } = row ?? { id: 'main' as const }
  void _id
  const merged = { ...DEFAULT_SETTINGS, ...rest }
  // Ancienne base (objectif de 2 séances, sans minimum dans l'app) : le nouvel objectif est 3 séances dont 2 dans l'app.
  if (row && (rest as Partial<Settings>).minInApp === undefined) return { ...merged, weeklyGoal: DEFAULT_SETTINGS.weeklyGoal, minInApp: DEFAULT_SETTINGS.minInApp }
  return merged
}

export async function saveSettings(patch: Partial<Settings>, d: AppDB = db): Promise<void> {
  const current = await loadSettings(d)
  await d.settings.put({ ...current, ...patch, id: 'main' })
}
