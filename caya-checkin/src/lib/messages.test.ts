import { describe, expect, it } from 'vitest'
import { fillTemplate, firstNameOf, mailtoLink, smsLink } from './messages'
import type { Person } from '../store/types'

function person(over: Partial<Person> = {}): Person {
  return {
    id: 'p1',
    name: 'Ada Lovelace',
    preferred: '',
    phone: '555-0100',
    email: 'ada@example.com',
    birthday: '',
    school: '',
    groupId: '',
    language: '',
    ministryLeader: false,
    tags: [],
    notes: '',
    firstSeen: '2026-05-06',
    archived: false,
    followups: [],
    snoozedUntil: '',
    ...over,
  }
}

const context = (over = {}) => ({
  person: person(),
  missed: 3,
  last: '2026-08-05',
  group: 'CAYA',
  ...over,
})

describe('firstNameOf', () => {
  it('uses the nickname when there is one', () => {
    expect(firstNameOf(person({ preferred: 'Gracie' }))).toBe('Gracie')
  })

  it('falls back to the first word of the full name', () => {
    expect(firstNameOf(person())).toBe('Ada')
  })

  it('copes with a single-word name', () => {
    expect(firstNameOf(person({ name: 'Cher' }))).toBe('Cher')
  })
})

describe('fillTemplate', () => {
  it('fills every supported placeholder', () => {
    expect(
      fillTemplate('Hi {first}, {name} missed {n} weeks, last here {last} at {group}.', context()),
    ).toBe('Hi Ada, Ada Lovelace missed 3 weeks, last here 2026-08-05 at CAYA.')
  })

  it('prefers the nickname for {first}', () => {
    expect(fillTemplate('Hi {first}', context({ person: person({ preferred: 'Addie' })}))).toBe(
      'Hi Addie',
    )
  })

  it('says something readable when they have never been', () => {
    expect(fillTemplate('Last here {last}', context({ last: null }))).toBe('Last here a while ago')
  })

  it('leaves an unrecognised placeholder exactly as typed', () => {
    expect(fillTemplate('Hi {first}, {nonsense} here', context())).toBe('Hi Ada, {nonsense} here')
  })

  it('leaves a stray brace alone rather than eating the sentence', () => {
    expect(fillTemplate('Meet at 7 {pm', context())).toBe('Meet at 7 {pm')
  })

  it('fills the same placeholder more than once', () => {
    expect(fillTemplate('{first}, {first}!', context())).toBe('Ada, Ada!')
  })

  it('returns an empty template unchanged', () => {
    expect(fillTemplate('', context())).toBe('')
  })
})

describe('links', () => {
  it('builds an sms link with the body encoded', () => {
    expect(smsLink('555-0100', 'Hi Ada, everything okay?')).toBe(
      'sms:555-0100?&body=Hi%20Ada%2C%20everything%20okay%3F',
    )
  })

  it('encodes an ampersand so it cannot truncate the message', () => {
    expect(smsLink('555', 'tea & cake')).toContain('tea%20%26%20cake')
  })

  it('builds a mailto link with a subject and body', () => {
    const link = mailtoLink('ada@example.com', 'CAYA', 'Hi Ada')
    expect(link.startsWith('mailto:ada@example.com?subject=CAYA&body=Hi%20Ada')).toBe(true)
  })
})
