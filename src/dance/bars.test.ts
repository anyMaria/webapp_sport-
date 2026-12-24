import { expect, it } from 'vitest'
import { songBars } from './bars'

it('garde le plus fort de chaque tranche, entre 0 et 1', () => expect(songBars([0.1, 0.5, 0.2, 0.25], 2)).toEqual([1, 0.5]))
it('accepte plus de barres que de mesures', () => expect(songBars([0.5, 1], 4)).toEqual([0.5, 0.5, 1, 1]))
