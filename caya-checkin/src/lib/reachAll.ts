import type { Person } from '../store/types'

/**
 * Reaching a whole list at once.
 *
 * The missed-gatherings card exists to answer "who has drifted?" in one glance,
 * and then made a leader open six separate texts to do anything about it. Six
 * taps, six chances to lose your place, and the eighth person quietly never got
 * a message. One link with every number on it is the difference between a list
 * that gets read and a list that gets acted on.
 */

/**
 * Only digits and a leading +. Phone numbers on this roster are typed by
 * whoever was at the door — "(813) 768-5110", "813.768.5110", "8137685110" —
 * and a messaging app handed the raw text makes a new conversation with a
 * contact nobody recognises, or refuses the link outright.
 */
export function tidyNumber(raw: string): string {
  const trimmed = raw.trim()
  const plus = trimmed.startsWith('+')
  const digits = trimmed.replace(/\D/g, '')
  if (!digits) return ''
  return (plus ? '+' : '') + digits
}

/** Everyone on the list who can actually be texted, de-duplicated. */
export function phoneList(people: ReadonlyArray<{ phone: string }>): string[] {
  const seen = new Set<string>()
  for (const person of people) {
    const number = tidyNumber(person.phone)
    if (number) seen.add(number)
  }
  return [...seen]
}

/**
 * One sms: link addressed to everybody.
 *
 * Recipients are separated by commas, which iOS, Android and every desktop
 * handler agree on; semicolons work on some and silently produce one broken
 * recipient on others.
 *
 * Deliberately NOT personalised. A message naming one person cannot be sent to
 * twelve, and quietly sending "Hi Marie" to the whole list is worse than
 * sending something plain, so the caller is expected to pass a message that
 * reads correctly to a stranger.
 */
export function everyoneSmsLink(people: ReadonlyArray<{ phone: string }>, body: string): string {
  const numbers = phoneList(people)
  if (numbers.length === 0) return ''
  const query = body.trim() ? `?&body=${encodeURIComponent(body.trim())}` : ''
  return `sms:${numbers.join(',')}${query}`
}

/** The numbers as text, for a leader who would rather paste them somewhere. */
export function phoneListText(people: readonly Person[]): string {
  return people
    .filter((p) => tidyNumber(p.phone))
    .map((p) => `${p.name}: ${p.phone.trim()}`)
    .join('\n')
}
