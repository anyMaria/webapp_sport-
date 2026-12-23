/** Place en ligne : 10 Go gratuits chez Cloudflare. On prévient tôt, et on s'arrête avant de payer. */
export const FREE_BYTES = 10e9
export const WARN_BYTES = 7e9
export const ALERT_BYTES = 8.5e9
export const STOP_BYTES = 9e9

export type SpaceLevel = 'ok' | 'warn' | 'alert' | 'full'
export const spaceLevel = (used: number): SpaceLevel => (used >= STOP_BYTES ? 'full' : used >= ALERT_BYTES ? 'alert' : used >= WARN_BYTES ? 'warn' : 'ok')
/** Un envoi qui ferait dépasser 9 Go ne commence pas. */
export const canUpload = (used: number, size: number) => used + size <= STOP_BYTES
const go = (n: number) => `${(Math.max(0, n) / 1e9).toFixed(1).replace('.', ',').replace(',0', '')} Go`
export const usedText = (used: number) => `${go(used)} sur ${go(FREE_BYTES)} gratuits`

export function spaceMessage(used: number): string | null {
  const level = spaceLevel(used)
  if (level === 'ok') return null
  if (level === 'full') return `L'espace en ligne est presque plein (${usedText(used)}). Les vidéos ne s'envoient plus, pour que tu ne paies rien. Tes découpages continuent de se synchroniser. Supprime une vidéo pour faire de la place.`
  return `Il reste ${go(FREE_BYTES - used)} gratuits en ligne. ${level === 'alert' ? 'Supprime une vidéo dont tu n’as plus besoin : au-delà de 9 Go, les envois s’arrêtent.' : 'Tu peux déjà choisir les vidéos dont tu n’as plus besoin.'}`
}
