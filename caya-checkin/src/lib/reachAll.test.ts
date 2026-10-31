import { describe, expect, it } from 'vitest'
import { everyoneSmsLink, phoneList, tidyNumber } from './reachAll'

/**
 * Texting a whole list at once.
 *
 * Every number here is shaped like one really on this roster — typed at the
 * door by whoever was holding the tablet, in whatever form they had it.
 */

describe('tidying a number somebody typed at the door', () => {
  it('strips the punctuation people actually use', () => {
    expect(tidyNumber('(813) 768-5110')).toBe('8137685110')
    expect(tidyNumber('813.768.5110')).toBe('8137685110')
    expect(tidyNumber('813 768 5110')).toBe('8137685110')
    expect(tidyNumber(' 8137685110 ')).toBe('8137685110')
  })

  it('keeps a leading + so an international number still dials', () => {
    expect(tidyNumber('+1 (509) 555-0134')).toBe('+15095550134')
  })

  it('drops a + that is not at the front, rather than inventing one', () => {
    expect(tidyNumber('813+768+5110')).toBe('8137685110')
  })

  it('gives nothing back for something that is not a number at all', () => {
    // "ask Rod", "no phone", "" — all real things found in this field.
    expect(tidyNumber('ask Rod')).toBe('')
    expect(tidyNumber('')).toBe('')
    expect(tidyNumber('   ')).toBe('')
  })
})

describe('collecting the numbers for a list of people', () => {
  it('leaves out everybody with no usable number', () => {
    const people = [{ phone: '(813) 768-5110' }, { phone: '' }, { phone: 'no phone' }]
    expect(phoneList(people)).toEqual(['8137685110'])
  })

  it('counts a repeated number once', () => {
    // Couples and families share a phone on this roster. Sending the same text
    // twice to one handset is how a reminder turns into a nuisance.
    const people = [{ phone: '(813) 768-5110' }, { phone: '813.768.5110' }]
    expect(phoneList(people)).toEqual(['8137685110'])
  })

  it('keeps the order they were listed in', () => {
    const people = [{ phone: '2' }, { phone: '1' }, { phone: '3' }]
    expect(phoneList(people)).toEqual(['2', '1', '3'])
  })
})

describe('the one link that reaches everybody', () => {
  const people = [{ phone: '(813) 768-5110' }, { phone: '239-651-9069' }]

  it('separates recipients with commas, which every platform agrees on', () => {
    // Semicolons work on some handlers and silently produce one broken
    // recipient on others, which looks like the message simply never arrived.
    expect(everyoneSmsLink(people, '')).toBe('sms:8137685110,2396519069')
  })

  it('carries the message, escaped', () => {
    const link = everyoneSmsLink(people, 'Missed you — everything alright?')
    expect(link.startsWith('sms:8137685110,2396519069?&body=')).toBe(true)
    expect(link).toContain(encodeURIComponent('Missed you — everything alright?'))
  })

  it('gives nothing back when nobody can be texted, so no empty link is offered', () => {
    expect(everyoneSmsLink([{ phone: '' }], 'hello')).toBe('')
    expect(everyoneSmsLink([], 'hello')).toBe('')
  })

  it('omits the body entirely rather than sending an empty one', () => {
    expect(everyoneSmsLink(people, '   ')).toBe('sms:8137685110,2396519069')
  })
})
