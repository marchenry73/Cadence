import { describe, expect, it } from 'vitest'
import { detectDelimiter, guessMapping, guessTarget, looksLikeHeader, parseCsv } from './csv'

describe('detectDelimiter', () => {
  it('finds commas, tabs and semicolons', () => {
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',')
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t')
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';')
  })

  it('is not fooled by commas inside quoted fields', () => {
    expect(detectDelimiter('name;email\n"Smith, John";j@x.com\n"Doe, Jane";d@x.com')).toBe(';')
  })

  it('falls back to a comma for a single column', () => {
    expect(detectDelimiter('name\nAda')).toBe(',')
  })
})

describe('parseCsv', () => {
  it('parses a plain file', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('keeps a comma inside a quoted field', () => {
    expect(parseCsv('name,city\n"Lovelace, Ada",London')).toEqual([
      ['name', 'city'],
      ['Lovelace, Ada', 'London'],
    ])
  })

  it('unescapes doubled quotes', () => {
    expect(parseCsv('note\n"She said ""hello"" twice"')).toEqual([
      ['note'],
      ['She said "hello" twice'],
    ])
  })

  it('keeps a line break inside a quoted field', () => {
    expect(parseCsv('note,who\n"line one\nline two",Ada')).toEqual([
      ['note', 'who'],
      ['line one\nline two', 'Ada'],
    ])
  })

  it('handles CRLF line endings', () => {
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('handles a lone carriage return as a line ending', () => {
    expect(parseCsv('a,b\r1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('keeps empty fields in place rather than collapsing them', () => {
    expect(parseCsv('a,b,c\n1,,3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', '3'],
    ])
  })

  it('reads a final row with no trailing newline', () => {
    expect(parseCsv('a\n1')).toEqual([['a'], ['1']])
  })

  it('drops the blank row that most exports end with', () => {
    expect(parseCsv('a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('strips a byte order mark from Excel', () => {
    expect(parseCsv('\uFEFFname,email\nAda,a@x.com')[0]).toEqual(['name', 'email'])
  })

  it('handles a quoted field containing the delimiter, quotes and a newline together', () => {
    const nasty = 'name,note\n"Byron, Ada","said ""hi""\nthen left"\n'
    expect(parseCsv(nasty)).toEqual([
      ['name', 'note'],
      ['Byron, Ada', 'said "hi"\nthen left'],
    ])
  })

  it('handles a semicolon file with quoted fields', () => {
    expect(parseCsv('name;city\n"Lovelace; Ada";London')).toEqual([
      ['name', 'city'],
      ['Lovelace; Ada', 'London'],
    ])
  })

  it('returns nothing for an empty file', () => {
    expect(parseCsv('')).toEqual([])
    expect(parseCsv('\n')).toEqual([])
  })
})

describe('looksLikeHeader', () => {
  it('accepts a normal header row', () => {
    expect(looksLikeHeader([['First Name', 'Last Name', 'Email']])).toBe(true)
  })

  it('rejects a row with an empty cell', () => {
    expect(looksLikeHeader([['First Name', '', 'Email']])).toBe(false)
  })

  it('rejects a row with duplicate names', () => {
    expect(looksLikeHeader([['Name', 'Name']])).toBe(false)
  })

  it('rejects a row that contains a number or a date', () => {
    expect(looksLikeHeader([['Ada', '42']])).toBe(false)
    expect(looksLikeHeader([['Ada', '7/4/1998']])).toBe(false)
  })

  it('rejects an empty file', () => {
    expect(looksLikeHeader([])).toBe(false)
  })
})

describe('guessTarget', () => {
  it('recognises the Elvanto style columns', () => {
    expect(guessTarget('First Name')).toBe('first')
    expect(guessTarget('Last Name')).toBe('last')
    expect(guessTarget('Email')).toBe('email')
    expect(guessTarget('Mobile')).toBe('phone')
    expect(guessTarget('Date of Birth')).toBe('birthday')
    expect(guessTarget('Demographic')).toBe('group')
  })

  it('recognises the other wordings the brief lists', () => {
    expect(guessTarget('given name')).toBe('first')
    expect(guessTarget('fname')).toBe('first')
    expect(guessTarget('surname')).toBe('last')
    expect(guessTarget('family name')).toBe('last')
    expect(guessTarget('Goes By')).toBe('preferred')
    expect(guessTarget('Nickname')).toBe('preferred')
    expect(guessTarget('e-mail')).toBe('email')
    expect(guessTarget('Cell')).toBe('phone')
    expect(guessTarget('Tel')).toBe('phone')
    expect(guessTarget('DOB')).toBe('birthday')
    expect(guessTarget('Team')).toBe('group')
    expect(guessTarget('Category')).toBe('group')
    expect(guessTarget('Labels')).toBe('tags')
    expect(guessTarget('Grade')).toBe('school')
    expect(guessTarget('Employer')).toBe('school')
    expect(guessTarget('Comments')).toBe('notes')
  })

  it('ignores case and spacing', () => {
    expect(guessTarget('  LAST   NAME ')).toBe('last')
  })

  it('prefers the nickname reading over the first-name reading', () => {
    expect(guessTarget('Preferred First Name')).toBe('preferred')
  })

  it('skips a column it does not recognise', () => {
    expect(guessTarget('Widget Count')).toBe('skip')
    expect(guessTarget('')).toBe('skip')
  })
})

describe('guessMapping', () => {
  it('maps a full Elvanto style header', () => {
    expect(
      guessMapping(['First Name', 'Last Name', 'Email', 'Mobile', 'Date of Birth', 'Demographic']),
    ).toEqual(['first', 'last', 'email', 'phone', 'birthday', 'group'])
  })

  it('does not assign the same target twice', () => {
    expect(guessMapping(['Email', 'Email Address'])).toEqual(['email', 'skip'])
  })

  it('allows more than one tag column', () => {
    expect(guessMapping(['Tags', 'Labels'])).toEqual(['tags', 'tags'])
  })
})
