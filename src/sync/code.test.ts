import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { tidyCode } from './engine'

it('remet en forme un code recopié à la main', () => {
  expect(tidyCode(' ABCDEF ghjkmn 234567 pqrstu ')).toBe('abcdef-ghjkmn-234567-pqrstu')
  expect(tidyCode('abcdefghjkmn234567pqrstu')).toBe('abcdef-ghjkmn-234567-pqrstu')
})
it('laisse un code personnel tel quel', () => expect(tidyCode(' Mon code à moi, assez long ')).toBe('Mon code à moi, assez long'))
