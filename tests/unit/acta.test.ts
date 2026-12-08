import { describe, expect, it } from 'vitest'
import { inWords } from '../../src/features/academic/ActaPage'

describe('nota en letras (acta)', () => {
  it('escribe las notas como en un acta', () => {
    expect(inWords(0)).toBe('cero')
    expect(inWords(16)).toBe('dieciséis')
    expect(inWords(22)).toBe('veintidós')
    expect(inWords(30)).toBe('treinta')
    expect(inWords(51)).toBe('cincuenta y uno')
    expect(inWords(87.75)).toBe('ochenta y ocho')
    expect(inWords(100)).toBe('cien')
    expect(inWords(104)).toBe('cien')
  })
})
