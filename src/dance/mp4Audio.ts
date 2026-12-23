/**
 * Sort la piste son (AAC) d'une vidéo MP4 ou MOV, sans lire le reste du fichier : seuls l'index et les morceaux de son
 * passent en mémoire. Rend un flux ADTS, que le navigateur sait décoder, et l'instant de la vidéo où il commence.
 */
export interface VideoAudio { bytes: Uint8Array<ArrayBuffer>; startSec: number }

const MAX_INDEX_BYTES = 30e6
const MAX_AUDIO_BYTES = 40e6
const type4 = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))

interface Box { type: string; from: number; to: number }
/** Boîtes contenues entre deux positions. `from` et `to` délimitent le contenu, sans l'en-tête. */
function boxes(v: DataView, from: number, to: number): Box[] {
  const out: Box[] = []
  for (let at = from; at + 8 <= to;) {
    let size = v.getUint32(at)
    let head = 8
    if (size === 1) { size = Number(v.getBigUint64(at + 8)); head = 16 }
    if (size === 0) size = to - at
    if (size < head) break
    out.push({ type: type4(v, at + 4), from: at + head, to: Math.min(to, at + size) })
    at += size
  }
  return out
}
function find(v: DataView, box: Box, ...path: string[]): Box | undefined {
  let here: Box | undefined = box
  for (const t of path) { if (!here) return undefined; here = boxes(v, here.from, here.to).find((b) => b.type === t) }
  return here
}

/** L'index du fichier (« moov »), au début ou à la fin selon les appareils. */
async function readIndex(file: Blob): Promise<DataView | null> {
  for (let at = 0; at + 8 <= file.size;) {
    const h = new DataView(await file.slice(at, at + 16).arrayBuffer())
    let size = h.getUint32(0)
    if (size === 1 && h.byteLength === 16) size = Number(h.getBigUint64(8))
    if (size === 0) size = file.size - at
    if (size < 8) return null
    if (type4(h, 4) === 'moov') return size > MAX_INDEX_BYTES ? null : new DataView(await file.slice(at, at + size).arrayBuffer())
    at += size
  }
  return null
}

/** Réglages AAC rangés dans la boîte « esds » : type, fréquence, voies. */
function aacConfig(v: DataView, stsd: Box): { profile: number; freq: number; channels: number } | null {
  for (let at = stsd.from; at + 4 < stsd.to; at++) {
    if (type4(v, at) !== 'esds') continue
    for (let p = at + 8; p + 6 < stsd.to; p++) {
      // Étiquette 5 (réglages du décodeur), précédée de l'étiquette 4 et de ses 13 octets.
      if (v.getUint8(p) !== 0x05) continue
      let q = p + 1
      while (v.getUint8(q) & 0x80) q++
      const len = v.getUint8(q)
      if (len < 2 || len > 64) continue
      const bits = v.getUint16(q + 1)
      const kind = bits >> 11
      const freq = (bits >> 7) & 15
      const channels = (bits >> 3) & 15
      if (freq > 12 || channels < 1 || channels > 7) continue
      return { profile: kind >= 1 && kind <= 4 ? kind : 2, freq, channels }
    }
  }
  return null
}

export async function extractAudio(file: Blob): Promise<VideoAudio | null> {
  const v = await readIndex(file)
  if (!v) return null
  const moov: Box = { type: 'moov', from: 8, to: v.byteLength }
  const mvhd = find(v, moov, 'mvhd')
  const trak = boxes(v, moov.from, moov.to).find((b) => {
    const hdlr = b.type === 'trak' && find(v, b, 'mdia', 'hdlr')
    return hdlr && type4(v, hdlr.from + 8) === 'soun'
  })
  const mdhd = trak && find(v, trak, 'mdia', 'mdhd')
  const stbl = trak && find(v, trak, 'mdia', 'minf', 'stbl')
  if (!trak || !mvhd || !mdhd || !stbl) return null
  const [stsd, stsz, stsc, stco, co64] = ['stsd', 'stsz', 'stsc', 'stco', 'co64'].map((t) => find(v, stbl, t))
  const offsets = stco ?? co64
  if (!stsd || !stsz || !stsc || !offsets) return null
  const conf = aacConfig(v, stsd)
  if (!conf) return null
  const scale = (b: Box) => v.getUint32(b.from + (v.getUint8(b.from) === 1 ? 20 : 12))

  // Tailles des trames, puis tranches du fichier où elles se trouvent.
  const same = v.getUint32(stsz.from + 4)
  const count = v.getUint32(stsz.from + 8)
  const sizes = Array.from({ length: count }, (_, i) => same || v.getUint32(stsz.from + 12 + i * 4))
  const slices: Blob[] = []
  const rules = v.getUint32(stsc.from + 4)
  const chunks = v.getUint32(offsets.from + 4)
  let frame = 0
  let total = 0
  for (let chunk = 1, rule = 0; chunk <= chunks && frame < count; chunk++) {
    while (rule + 1 < rules && v.getUint32(stsc.from + 8 + (rule + 1) * 12) <= chunk) rule++
    let bytes = 0
    for (let n = v.getUint32(stsc.from + 12 + rule * 12); n > 0 && frame < count; n--) bytes += sizes[frame++]!
    const at = stco ? v.getUint32(offsets.from + 8 + (chunk - 1) * 4) : Number(v.getBigUint64(offsets.from + 8 + (chunk - 1) * 8))
    slices.push(file.slice(at, at + bytes))
    total += bytes
  }
  if (!frame || total > MAX_AUDIO_BYTES) return null
  const raw = new Uint8Array(await new Blob(slices).arrayBuffer())
  if (raw.length !== total) return null

  // Chaque trame reçoit un petit en-tête ADTS.
  const bytes = new Uint8Array(total + frame * 7)
  for (let i = 0, src = 0, dst = 0; i < frame; i++) {
    const n = sizes[i]!
    const len = n + 7
    bytes.set([0xff, 0xf1, ((conf.profile - 1) << 6) | (conf.freq << 2) | (conf.channels >> 2), ((conf.channels & 3) << 6) | (len >> 11), (len >> 3) & 255, ((len & 7) << 5) | 0x1f, 0xfc], dst)
    bytes.set(raw.subarray(src, src + n), dst + 7)
    src += n
    dst += len
  }

  // Liste de montage : silence ajouté avant le son, ou début du son à ignorer.
  let startSec = 0
  const elst = find(v, trak, 'edts', 'elst')
  if (elst) {
    const long = v.getUint8(elst.from) === 1
    const step = long ? 20 : 12
    for (let i = 0; i < v.getUint32(elst.from + 4); i++) {
      const at = elst.from + 8 + i * step
      const media = long ? Number(v.getBigInt64(at + 8)) : v.getInt32(at + 4)
      if (media >= 0) { startSec -= media / scale(mdhd); break }
      startSec += (long ? Number(v.getBigUint64(at)) : v.getUint32(at)) / scale(mvhd)
    }
  }
  return { bytes, startSec }
}
