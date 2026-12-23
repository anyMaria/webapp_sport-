import { describe, expect, it } from 'vitest'
import { plainName } from './names'

describe('plainName', () => {
  it.each(['IMG_4032', 'VID_20251223_214455', 'video', '7412345678901234567', 'RPReplay_Final1766523000', 'a3f1c2d4-55e6-47f8-90ab-1234567890cd', '', 'ssstik_1766523000123456', 'IMG_4032 (1)'])('remplace « %s »', (t) => expect(plainName(t, 'Vidéo du prof')).toBe('Vidéo du prof'))
  it.each(['Bachata cours 3', 'prof', 'song', 'Aya Nakamura - Djadja', 'Vidéo du mardi', 'vogue_part2', 'Final'])('garde « %s »', (t) => expect(plainName(t, 'x')).toBe(t))
})
