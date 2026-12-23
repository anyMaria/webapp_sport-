import { describe, expect, it } from 'vitest'
import { ENV_RATE, findOffset, onsets } from './align'

const SR = 8000
let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
/** Percussions irrégulières, comme une vraie chanson. */
function song(sec: number): Float32Array {
  const out = new Float32Array(sec * SR)
  for (let t = 0; t < sec; t += [0.25, 0.5, 0.375, 0.75][Math.floor(rnd() * 4)]!) {
    const amp = 0.2 + 0.8 * rnd()
    for (let i = 0, at = Math.floor(t * SR); i < 900 && at + i < out.length; i++) out[at + i]! += amp * Math.exp(-i / 200) * (rnd() * 2 - 1)
  }
  return out
}
const noisy = (x: Float32Array, noise: number) => x.map((v) => v * 0.4 + (rnd() * 2 - 1) * noise)
const music = song(60)

describe('calage automatique', () => {
  it('trouve où la vidéo commence dans la chanson, malgré le bruit de la salle', () => {
    const video = noisy(music.slice(17.36 * SR, 42 * SR), 0.03)
    expect(Math.abs(findOffset(onsets(video, SR), onsets(music, SR))!.offsetSec - 17.36)).toBeLessThan(0.02)
  })
  it('trouve aussi une chanson qui démarre après le début de la vidéo', () => {
    const video = new Float32Array(40 * SR)
    video.set(music.subarray(0, 34 * SR), 6 * SR)
    expect(Math.abs(findOffset(onsets(noisy(video, 0.02), SR), onsets(music, SR))!.offsetSec + 6)).toBeLessThan(0.02)
  })
  it('propose quand même un passage quand la chanson se répète, en le disant', () => {
    const bar = music.slice(0, 4 * SR)
    const loop = new Float32Array(40 * SR)
    for (let i = 0; i < 10; i++) loop.set(bar, i * 4 * SR)
    const got = findOffset(onsets(loop.slice(8 * SR, 28 * SR), SR), onsets(loop, SR))!
    expect(got.sure).toBe(false)
    const off = got.offsetSec % 4
    expect(Math.min(off, 4 - off)).toBeLessThan(0.02)
  })
  it('ne propose rien pour une autre chanson, ou un son trop court', () => {
    expect(findOffset(onsets(song(30), SR), onsets(music, SR))).toBeNull()
    expect(findOffset([new Float32Array(ENV_RATE)], onsets(music, SR))).toBeNull()
  })
})
