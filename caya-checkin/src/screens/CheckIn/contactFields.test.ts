import { describe, expect, it } from 'vitest'
import { contactFieldsFor, contactPatch, contactPrompt } from './contactFields'
import type { Person } from '../../store/types'

/**
 * What the door asks for, and what it is allowed to write.
 *
 * Rewritten after the 2026-10-21 disk restore. Two real failures came out of
 * this file and both are pinned down below, because neither announced itself:
 *
 *   - an empty box overwriting a phone number already on file, which silently
 *     emptied the field the whole follow-up queue runs on;
 *   - details from the previous person surviving onto a newly added one.
 *
 * A shared screen in a doorway is also the reason nothing already on file is
 * ever printed back onto it.
 */

function person(over: Partial<Person> = {}): Person {
  return {
    id: 'p1',
    name: 'Marie Joseph',
    preferred: '',
    phone: '',
    email: '',
    birthday: '',
    school: '',
    groupId: '',
    language: '',
    ministryLeader: false,
    tags: [],
    notes: '',
    firstSeen: '2026-09-02',
    archived: false,
    followups: [],
    snoozedUntil: '',
    ...over,
  }
}

describe('what a new face is asked for', () => {
  it('asks a stranger for both', () => {
    expect(contactFieldsFor(true, 'new')).toEqual({ email: true, phone: true })
  })

  it('asks nobody when the group has switched asking off', () => {
    expect(contactFieldsFor(true, 'never')).toEqual({ email: false, phone: false })
    expect(contactFieldsFor(false, 'never')).toEqual({ email: false, phone: false })
  })

  it('asks everybody when the group has chosen always', () => {
    expect(contactFieldsFor(false, 'always')).toEqual({ email: true, phone: true })
  })

  it('leaves a familiar face alone on the "new only" setting', () => {
    expect(contactFieldsFor(false, 'new')).toEqual({ email: false, phone: false })
  })
})

describe('what somebody who tapped their own name is offered', () => {
  it('offers nothing at all when asking is switched off', () => {
    const prompt = contactPrompt(person({ phone: '', email: '' }), 'never')
    expect(prompt.show).toBe(false)
    expect(prompt.fields).toEqual({ email: false, phone: false })
  })

  it('names what is actually missing', () => {
    expect(contactPrompt(person({ email: 'a@b.c' }), 'new').message).toContain('phone number')
    expect(contactPrompt(person({ phone: '813-555-0142' }), 'new').message).toContain('email')
  })

  it('asks for both when it has neither', () => {
    const prompt = contactPrompt(person(), 'new')
    expect(prompt.missing).toBe(true)
    expect(prompt.fields).toEqual({ email: true, phone: true })
  })

  /**
   * Only the blank half opens. The other is already on file, and reprinting it
   * on a screen other people are queueing at hands somebody's phone number to
   * whoever is standing behind them.
   */
  it('opens only the empty box, never the one already filled', () => {
    const prompt = contactPrompt(person({ email: 'marie@example.com' }), 'new')
    expect(prompt.fields).toEqual({ email: false, phone: true })
  })

  it('still offers a change when everything is already on file', () => {
    // People change numbers, and a text to a dead number looks exactly like
    // one that was ignored.
    const prompt = contactPrompt(person({ phone: '813-555-0142', email: 'a@b.c' }), 'new')
    expect(prompt.show).toBe(true)
    expect(prompt.missing).toBe(false)
    expect(prompt.action).toBe('Change')
  })

  it('treats whitespace as nothing on file', () => {
    expect(contactPrompt(person({ phone: '   ', email: '  ' }), 'new').missing).toBe(true)
  })
})

describe('what actually gets written', () => {
  it('fills a blank field', () => {
    expect(contactPatch(person(), 'marie@example.com', '813-555-0142')).toEqual({
      email: 'marie@example.com',
      phone: '813-555-0142',
    })
  })

  /**
   * The expensive one. Leaving a box empty must never be read as "delete what
   * you have" — the follow-up queue, the reach-out list and every reminder run
   * off these two fields, and a quietly emptied phone number is indistinguishable
   * from a person who never gave one.
   */
  it('never empties a field because a box was left blank', () => {
    const known = person({ phone: '813-555-0142', email: 'marie@example.com' })
    expect(contactPatch(known, '', '')).toEqual({})
    expect(contactPatch(known, '', '', true)).toEqual({})
  })

  it('leaves an existing value alone unless replacing was asked for', () => {
    const known = person({ phone: '813-555-0142' })
    expect(contactPatch(known, '', '239-555-0100')).toEqual({})
  })

  it('replaces only after somebody deliberately chose to change it', () => {
    const known = person({ phone: '813-555-0142' })
    expect(contactPatch(known, '', '239-555-0100', true)).toEqual({ phone: '239-555-0100' })
  })

  it('writes nothing when the typed value is what is already there', () => {
    const known = person({ phone: '813-555-0142', email: 'marie@example.com' })
    expect(contactPatch(known, 'marie@example.com', '813-555-0142', true)).toEqual({})
  })

  it('trims what was typed, so a stray space is not a different number', () => {
    expect(contactPatch(person(), '  marie@example.com ', ' 813-555-0142 ')).toEqual({
      email: 'marie@example.com',
      phone: '813-555-0142',
    })
  })

  it('writes one half without touching the other', () => {
    const known = person({ email: 'marie@example.com' })
    expect(contactPatch(known, '', '813-555-0142')).toEqual({ phone: '813-555-0142' })
  })
})
