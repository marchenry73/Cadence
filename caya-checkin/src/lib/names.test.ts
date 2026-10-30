import { describe, expect, it } from 'vitest'
import { titleCaseName } from './names'

describe('titleCaseName', () => {
  it('capitalises a name typed entirely in lower case', () => {
    expect(titleCaseName('marc')).toBe('Marc')
    expect(titleCaseName('marc henry')).toBe('Marc Henry')
  })

  it('capitalises after a hyphen and an apostrophe', () => {
    expect(titleCaseName("o'brien")).toBe("O'Brien")
    expect(titleCaseName('mary-jane')).toBe('Mary-Jane')
    expect(titleCaseName('anne-marie o’neill')).toBe('Anne-Marie O’Neill')
  })

  it('leaves a word alone when it already contains a capital', () => {
    // Flattening these would be destroying the name to satisfy a format rule.
    expect(titleCaseName('DeAngelo')).toBe('DeAngelo')
    expect(titleCaseName('McDonald')).toBe('McDonald')
    expect(titleCaseName('van Dyke')).toBe('Van Dyke')
    expect(titleCaseName('LaToya')).toBe('LaToya')
  })

  it('handles a mix of typed and already-capitalised words', () => {
    expect(titleCaseName('marc DeAngelo')).toBe('Marc DeAngelo')
  })

  it('collapses runs of whitespace and trims', () => {
    expect(titleCaseName('  marc   henry  ')).toBe('Marc Henry')
  })

  it('leaves an all-caps name as typed', () => {
    expect(titleCaseName('MARC')).toBe('MARC')
  })

  it('copes with an empty string and with spaces only', () => {
    expect(titleCaseName('')).toBe('')
    expect(titleCaseName('   ')).toBe('')
  })

  it('does not choke on an accented name', () => {
    expect(titleCaseName('renée')).toBe('Renée')
    expect(titleCaseName('José')).toBe('José')
  })

  it('is stable when applied twice', () => {
    const once = titleCaseName('marc henry')
    expect(titleCaseName(once)).toBe(once)
  })
})
