import { describe, expect, it } from 'vitest'
import { friendlyWriteError, NO_STORAGE } from './space'

const err = (name: string, message: string) => Object.assign(new Error(message), { name })

describe('messages quand un fichier ne se range pas', () => {
  it('navigation privée : explique quoi faire', () => {
    expect(friendlyWriteError(err('UnknownError', 'The operation failed for an unknown transient reason (e.g. out of memory).'))).toBe(NO_STORAGE)
    // Le worker ne transmet que le texte.
    expect(friendlyWriteError(new Error('The operation failed for an unknown transient reason (e.g. out of memory).'))).toBe(NO_STORAGE)
  })
  it('plus de place : le dit, pour une musique aussi', () => {
    expect(friendlyWriteError(err('QuotaExceededError', ''), 'cette musique')).toContain('plus assez de place pour cette musique')
  })
})
