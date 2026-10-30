import type { ContactMode, Person } from '../../store/types'

export interface ContactFields {
  email: boolean
  phone: boolean
}

/**
 * Which contact boxes to put in front of a NEW face.
 *
 * Only for somebody we have no record of. A person who tapped their own name is
 * handled by contactPrompt below, and gets no boxes at all until they ask for
 * them.
 */
export function contactFieldsFor(looksNew: boolean, mode: ContactMode): ContactFields {
  if (mode === 'never') return { email: false, phone: false }
  const ask = mode === 'always' || looksNew
  return { email: ask, phone: ask }
}

export interface ContactPrompt {
  /** Offer anything at all. False when the group has asking switched off. */
  show: boolean
  /** Something is genuinely absent from their record. */
  missing: boolean
  /** Which boxes to open if they take up the offer. */
  fields: ContactFields
  /** One short line, e.g. "We don't have your phone number." */
  message: string
  /** The button beside it: "Add" or "Change". */
  action: string
}

/**
 * What to offer somebody who just tapped their own name.
 *
 * A single quiet line and a small button — never an open box. Two empty fields
 * appearing under your own name reads as "we have no idea who you are", and on
 * a door tablet with a queue behind you it is the moment people stop reading and
 * just hit the big button. So the default is nothing to fill in: the offer is
 * one line, and the boxes only exist once somebody deliberately asks for them.
 *
 * Both halves are offered, not just the gap. "We have your details — change
 * them?" matters as much as filling a blank: people change numbers, and a
 * follow-up sent to a dead number is indistinguishable from one nobody answered.
 */
export function contactPrompt(person: Person, mode: ContactMode): ContactPrompt {
  const noEmail = person.email.trim() === ''
  const noPhone = person.phone.trim() === ''

  if (mode === 'never') {
    return {
      show: false,
      missing: false,
      fields: { email: false, phone: false },
      message: '',
      action: '',
    }
  }

  if (noEmail || noPhone) {
    const what = noEmail && noPhone ? 'a phone number or email' : noPhone ? 'your phone number' : 'your email'
    return {
      show: true,
      missing: true,
      // Only the blank half opens. Nothing on file is put back on the screen.
      fields: { email: noEmail, phone: noPhone },
      message: `We don’t have ${what}.`,
      action: 'Add it',
    }
  }

  return {
    show: true,
    missing: false,
    fields: { email: true, phone: true },
    message: 'We have your phone and email.',
    action: 'Change',
  }
}

/**
 * The contact details to write, given what is on file and what was typed.
 *
 * Two modes, and the difference is the whole point:
 *
 * - Filling gaps (the default). Only a blank field is written. A patch that
 *   overwrote a number already on file is how an empty box quietly erases the
 *   phone number the follow-up queue runs on.
 * - Replacing, which happens ONLY after somebody taps "Change" against their own
 *   name. Then a different value is meant to replace the old one — but a blank
 *   box still writes nothing, so backing out of the form cannot wipe a record.
 */
export function contactPatch(
  existing: Person,
  typedEmail: string,
  typedPhone: string,
  replacing = false,
): { email?: string; phone?: string } {
  const patch: { email?: string; phone?: string } = {}
  const email = typedEmail.trim()
  const phone = typedPhone.trim()

  if (email && (replacing || !existing.email.trim()) && email !== existing.email.trim()) {
    patch.email = email
  }
  if (phone && (replacing || !existing.phone.trim()) && phone !== existing.phone.trim()) {
    patch.phone = phone
  }
  return patch
}
