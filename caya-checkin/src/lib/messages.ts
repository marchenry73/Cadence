import type { MessageTemplate, Person } from '../store/types'

/**
 * Fills a template for one person.
 *
 * Placeholders are deliberately few and obvious: a leader editing wording on a
 * phone should not have to learn a syntax. Anything unrecognised is left exactly
 * as typed rather than silently deleted, so a stray brace never eats a sentence.
 */
export interface MessageContext {
  person: Person
  /** Gatherings missed in a row. */
  missed: number
  /** The date they were last here, or null. */
  last: string | null
  group: string
}

export function firstNameOf(person: Person): string {
  return person.preferred.trim() || (person.name.trim().split(/\s+/)[0] ?? person.name)
}

export function fillTemplate(body: string, context: MessageContext): string {
  const values: Record<string, string> = {
    first: firstNameOf(context.person),
    name: context.person.name,
    n: String(context.missed),
    last: context.last ?? 'a while ago',
    group: context.group,
  }

  return body.replace(/\{(\w+)\}/g, (whole, key: string) => {
    const value = values[key]
    return value === undefined ? whole : value
  })
}

/** An sms: link that opens the phone's own messaging app with the text ready. */
export function smsLink(phone: string, body: string): string {
  // The ?&body= form is what iOS needs; Android accepts it too.
  return `sms:${phone}?&body=${encodeURIComponent(body)}`
}

export function mailtoLink(email: string, subject: string, body: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function templateById(
  templates: readonly MessageTemplate[],
  id: string,
): MessageTemplate | undefined {
  return templates.find((t) => t.id === id)
}
