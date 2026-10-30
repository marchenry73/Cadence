/** A calendar date with no time or zone, e.g. "2026-08-31". */
export type ISODate = string

/** Milliseconds since the epoch. */
export type Timestamp = number

/**
 * What came of a follow-up. Recorded so the next leader to open the queue can
 * see that someone already tried, and how it went, rather than calling again.
 * "" means the outcome was never recorded, which is not the same as no answer.
 */
export type ContactOutcome =
  | ''
  | 'reached'
  | 'left-message'
  | 'texted'
  | 'no-response'
  | 'wants-followup'
  | 'not-interested'

export const CONTACT_OUTCOMES: Array<{ value: ContactOutcome; label: string }> = [
  { value: '', label: 'Not recorded' },
  { value: 'reached', label: 'Spoke with them' },
  { value: 'left-message', label: 'Left a message' },
  { value: 'texted', label: 'Sent a text' },
  { value: 'no-response', label: 'No response' },
  { value: 'wants-followup', label: 'Wants a follow-up' },
  { value: 'not-interested', label: 'Not interested' },
]

export interface Followup {
  at: Timestamp
  note: string
  /** Leader id. */
  by: string
  outcome: ContactOutcome
}

/**
 * Which language someone can follow a small group in.
 *
 * "" is deliberately distinct from "both": nobody has asked them yet. Groups
 * are held in English, with bilingual people seated beside anyone who speaks
 * only Creole to translate — so an unrecorded person who turns out to speak
 * only Creole is exactly who gets left without a translator. Guessing is how
 * that happens.
 */
export type Language = '' | 'creole' | 'english' | 'both'

export interface Person {
  id: string
  /** Full name. Unique case-insensitively across the roster. */
  name: string
  /** Nickname. May be empty. */
  preferred: string
  phone: string
  email: string
  /** "MM-DD" or "YYYY-MM-DD". May be empty. */
  birthday: string
  /** School or work. Free text. */
  school: string
  /** "" means no small group. */
  groupId: string
  language: Language
  /**
   * One of the people who lead the ministry itself, as distinct from leading a
   * small group. Three consequences and no others: a label on their profile, a
   * marker on the roster, and no chasing — a leader who misses a Wednesday is
   * not somebody a volunteer should be ringing about it. Birthdays still show,
   * because that is not chasing.
   */
  ministryLeader: boolean
  tags: string[]
  /** Leader notes. Encrypted at rest once a passphrase is set. */
  notes: string
  /**
   * The day this record was created, which is NOT necessarily the day they
   * first attended. A bulk import stamps every record with the day of the
   * import; a leader can set it by hand to say "they had been coming before we
   * started recording". Never read this alone to decide whether someone is new
   * — use joinedOn(), which reconciles it against actual attendance.
   */
  firstSeen: ISODate
  archived: boolean
  followups: Followup[]
  /**
   * Keep this person out of the follow-up queue until after this date. A leader
   * who has just spoken to someone does not want them back at the top of the
   * list next Wednesday. "" means not snoozed.
   */
  snoozedUntil: ISODate
}

/**
 * Where a check-in time came from — which is not the same question as whether
 * there is a number in the `t` field.
 *
 * "recorded"  — someone tapped their name and the clock was read at that moment.
 *               This is the only value whose time may be shown as a fact.
 * "imported"  — came from the old Jotform export, which has a date and no clock
 *               time at all.
 * "corrected" — a leader marked someone present for a past gathering. We know
 *               the night; nobody knows the minute.
 *
 * The distinction is not academic. 413 of this group's 469 historical records
 * carry a timestamp of exactly 19:05:00 — a value the import invented so the
 * field would not be empty. Every report rendered it as "7:05:00 PM" beside a
 * person's name, which reads as an observation and is not one. A missing time
 * has to be visibly missing.
 */
export type TimeSource = 'recorded' | 'imported' | 'corrected'

/**
 * The exact local clock time the 2026 import stamped on every record it created,
 * and the same value the profile screen used when a leader corrected a past
 * gathering. A real check-in landing on this precise millisecond is possible but
 * astronomically unlikely; 413 of them is not.
 */
export const IMPORT_STAMP = { hours: 19, minutes: 5 }

export interface Attendance {
  /** Person id. */
  p: string
  /** Milliseconds since the epoch, or 0 when src is "imported". */
  t: Timestamp
  /** Idempotency key, so a double tap can never double-count. */
  op: string
  /** Leader id, or "" when the person checked themselves in. */
  by: string
  src: TimeSource
}

export interface Session {
  id: string
  /** Unique. One gathering per date. */
  date: ISODate
  label: string
  note: string
  present: Attendance[]
}

export interface PrayerNote {
  at: Timestamp
  text: string
  by: string
}

export type PrayerStatus = 'open' | 'prayed'

export interface Prayer {
  id: string
  /** Person id, or "" when the request could not be matched to anyone. */
  pid: string
  /** The name as typed, kept for unmatched requests. */
  name: string
  at: Timestamp
  /** Encrypted at rest once a passphrase is set. */
  text: string
  status: PrayerStatus
  by: string
  notes: PrayerNote[]
}

export type LeaderRole = 'admin' | 'leader'

export interface Leader {
  id: string
  name: string
  /** PBKDF2-SHA256 derived bits, base64. Never the passcode itself. */
  pinHash: string
  /** 16 random bytes, base64. Unique per leader. */
  pinSalt: string
  role: LeaderRole
  active: boolean
}

export interface SmallGroup {
  id: string
  name: string
  /**
   * The person who leads this group, by Person id. "" means nobody yet.
   *
   * A Person rather than a Leader account: the people who lead small groups are
   * members of the ministry, and most of them have no reason to sign into the
   * app at all. A bilingual leader counts as a translator for their own group,
   * and they are never moved out of it when sizes are evened.
   */
  leaderId: string
}

export type ContactMode = 'new' | 'always' | 'never'

/**
 * A follow-up message a leader can send with one tap. The body may contain
 * {first}, {name}, {n} (gatherings missed) and {last} (the date they were last
 * here); those are filled in before the sms: or mailto: link opens.
 */
export interface MessageTemplate {
  id: string
  label: string
  body: string
}

export interface Settings {
  group: string
  contactMode: ContactMode
  askPrayer: boolean
  kiosk: boolean
  groups: SmallGroup[]
  tags: string[]
  /**
   * WHEN THE GROUP MEETS. Weekday numbers, 0 = Sunday, 3 = Wednesday.
   *
   * One of three separate ideas that used to share a single list. Keeping them
   * apart is the whole point: a date being a gathering, a date being a one-off
   * event, and a date being editable are different questions with different
   * answers, and answering them from one field is how a stray Thursday ended up
   * in six months of Wednesday history.
   */
  meetingDays: number[]
  /**
   * EXTRA GATHERINGS. One-off dates the group really did meet outside the
   * normal weekday — a retreat, a special night. Check-in accepts these, and
   * they count as gatherings in every statistic.
   */
  specialDates: ISODate[]
  /**
   * PERMISSION TO EDIT THE PAST, and nothing else. A date listed here can have
   * its attendance corrected by a leader. Being listed here does NOT make a
   * date a gathering, does NOT open self-service check-in, and does NOT affect
   * any statistic. Empty by default, which is what makes history read-only.
   */
  correctionDates: ISODate[]
  templates: MessageTemplate[]
  /**
   * WHOSE LEADER IS AWAY TONIGHT, by standing-group id.
   *
   * A group whose leader is away does not meet; its people are spread evenly
   * across the groups that do (see planCircles in src/lib/circles.ts). Tied to
   * a date so it clears itself — a leader away this Wednesday is not away next
   * Wednesday, and anything that had to be remembered and undone every week
   * would eventually be left on by mistake.
   *
   * Replaced `circleCount`, a bare number of circles. What actually changes the
   * shape of a night is which leaders turned up, so that is what is recorded.
   */
  awayTonight: { date: ISODate; groupIds: string[] }
  /**
   * WHETHER TO TELL PEOPLE THEIR SMALL GROUP when they check in.
   *
   * Some weeks there are no small groups at all — a guest speaker, a joint
   * night, a social. On those weeks "Your small group: Group B" sends thirty
   * people looking for a circle that is not happening, which is worse than
   * saying nothing.
   *
   * Separate from awayTonight on purpose: a night can still HAVE groups that
   * nobody should be sent to yet, and a night with no groups is not the same as
   * a night with one big one. Defaults to true, which is what the app did
   * before this existed.
   */
  announceGroups: boolean
  schemaVersion: number
}

export interface StoreState {
  people: Person[]
  sessions: Session[]
  prayers: Prayer[]
  leaders: Leader[]
  settings: Settings
}

export const SCHEMA_VERSION = 10

export const DEFAULT_TEMPLATES: MessageTemplate[] = [
  {
    id: 'missed',
    label: 'Missed you',
    body: 'Hi {first}, we missed you the last {n} weeks at CAYA. Everything okay? Would be good to see you Wednesday.',
  },
  {
    id: 'welcome',
    label: 'Welcome a new face',
    body: 'Hi {first}, so glad you came along to CAYA. Hope to see you again this Wednesday.',
  },
  {
    id: 'birthday',
    label: 'Happy birthday',
    body: 'Happy birthday {first}! Hope you have a great day.',
  },
]

export const DEFAULT_SETTINGS: Settings = {
  group: 'CAYA',
  contactMode: 'new',
  askPrayer: true,
  kiosk: false,
  groups: [],
  tags: [],
  meetingDays: [3],
  specialDates: [],
  correctionDates: [],
  templates: DEFAULT_TEMPLATES,
  awayTonight: { date: '', groupIds: [] },
  announceGroups: true,
  schemaVersion: SCHEMA_VERSION,
}
