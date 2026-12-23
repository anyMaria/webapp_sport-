const NOISE = /^(img|vid|mov|dsc|pxl|video|vidéo|trim|copy|download|ssstik|snaptik|whatsapp|screen|recording)?\d*$/i

/** Un nom donné par l'appareil (IMG_4032, un identifiant TikTok, une date) ne dit rien : on montre le nom simple à la place. */
export function plainName(title: string, fallback: string): string {
  const t = title.trim()
  if (/^rpreplay/i.test(t) || /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(t)) return fallback
  return t.split(/[\s_.()-]+/).every((word) => NOISE.test(word)) ? fallback : t
}

export const VIDEO_NAME = 'Vidéo du prof'
export const SONG_NAME = 'Ma musique'
export const videoName = (v: { title: string }) => plainName(v.title, VIDEO_NAME)
export const songName = (t: { title: string }) => plainName(t.title, SONG_NAME)
