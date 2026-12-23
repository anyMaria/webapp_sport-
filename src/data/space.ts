import { readStorageInfo, formatBytes } from './opfs'

export const LOW_SPACE_RATIO = 0.8

export class NotEnoughSpaceError extends Error {}

/** Refuse un import qui ne tiendrait pas, avec un message clair, avant de copier quoi que ce soit. */
export async function assertSpaceFor(bytes: number): Promise<void> {
  const { usage, quota } = await readStorageInfo()
  if (!quota) return // estimation indisponible : on tente quand même
  const free = quota - usage
  if (bytes * 1.05 > free) {
    throw new NotEnoughSpaceError(`Pas assez de place : il reste ${formatBytes(Math.max(0, free))} et cette vidéo en demande ${formatBytes(bytes)}. Supprime une vidéo dans les Réglages, puis réessaie.`)
  }
}

export async function isSpaceLow(): Promise<boolean> {
  const { usage, quota } = await readStorageInfo()
  return quota > 0 && usage / quota >= LOW_SPACE_RATIO
}

/** Safari en navigation privée répond « The operation failed for an unknown transient reason (e.g. out of memory) ». */
export const NO_STORAGE = "Ce navigateur refuse d'enregistrer des fichiers. C'est le cas en navigation privée : ouvre la même adresse dans un onglet normal. Si l'onglet est déjà normal, ferme complètement le navigateur et rouvre-le."

/** Message lisible pour une erreur d'écriture (quota dépassé, fichier illisible…). */
export function friendlyWriteError(e: unknown, what = 'cette vidéo'): string {
  const err = e as { name?: string; message?: string }
  if (err.name === 'QuotaExceededError' || /quota|space/i.test(err.message ?? '')) return `L'appareil n'a plus assez de place pour ${what}. Supprime une vidéo dans les Réglages, puis réessaie.`
  if (err.name === 'UnknownError' || err.name === 'SecurityError' || /transient|insecure/i.test(err.message ?? '')) return NO_STORAGE
  return err.message || "L'import a échoué. Réessaie avec ce fichier."
}
