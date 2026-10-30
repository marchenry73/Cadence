import { migrate } from './migrations'
import { SCHEMA_VERSION } from '../store/types'
import type { StoreState } from '../store/types'
import { isEncrypted } from '../lib/crypto/secretbox'
import type { KeyBundle } from '../lib/crypto/secretbox'

/**
 * Checking a backup before it replaces six months of real attendance.
 *
 * Restore used to do three things: parse the JSON, run the migration, and check
 * that two fields were arrays. Everything else — ids that collide, attendance
 * pointing at people the file does not contain, dates that are not dates — went
 * straight into the database, replacing the only copy of the data that exists.
 *
 * There is no server to restore from if this goes wrong. So: read the whole
 * file, decide, and only then write. Never half of it.
 */

export interface BackupSummary {
  people: number
  sessions: number
  attendanceRecords: number
  prayers: number
  leaders: number
  earliest: string | null
  latest: string | null
  schemaVersion: number
  exportedAt: string | null
  /** Whether the file carries the key that opens its own sealed records. */
  hasKeys: boolean
  /** How many records in the file are sealed and need that key. */
  sealedRecords: number
  /** Migrations that would be applied on the way in. */
  migrations: string[]
}

export type RestoreCheck =
  | {
      ok: true
      state: StoreState
      summary: BackupSummary
      warnings: string[]
      /** The sealed key bundle, when the file has one. Null otherwise. */
      keys: KeyBundle | null
    }
  | { ok: false; problems: string[] }

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** A real calendar date, not merely a string shaped like one. */
function isRealDate(value: unknown): boolean {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  if (y === undefined || m === undefined || d === undefined) return false
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
}

/**
 * A key bundle, or null. Every field is checked: a half-written bundle that
 * looks present but cannot unwrap anything is worse than no bundle at all,
 * because the restore would report success and the records would still be
 * unreadable.
 */
function readKeyBundle(value: unknown): KeyBundle | null {
  if (!isRecord(value)) return null
  const { publicKey, wrappedPrivateKey, wrapIv, salt } = value
  if (
    typeof publicKey !== 'string' ||
    typeof wrappedPrivateKey !== 'string' ||
    typeof wrapIv !== 'string' ||
    typeof salt !== 'string'
  ) {
    return null
  }
  if (!publicKey || !wrappedPrivateKey || !wrapIv || !salt) return null
  return { publicKey, wrappedPrivateKey, wrapIv, salt }
}

export function checkBackup(text: string): RestoreCheck {
  const problems: string[] = []

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, problems: ['This is not valid JSON. Paste the whole backup file.'] }
  }

  if (!isRecord(parsed)) {
    return { ok: false, problems: ['A backup must be a single JSON object.'] }
  }

  const claimed = parsed['schemaVersion']
  if (typeof claimed === 'number' && claimed > SCHEMA_VERSION) {
    return {
      ok: false,
      problems: [
        `This backup was written by a newer version of the app (schema ${claimed}; this app reads ${SCHEMA_VERSION}). Update the app before restoring it.`,
      ],
    }
  }

  let state: StoreState
  let migrations: string[]
  try {
    const result = migrate(parsed)
    state = result.state
    migrations = result.applied
  } catch (error) {
    return {
      ok: false,
      problems: [error instanceof Error ? error.message : 'This backup could not be read.'],
    }
  }

  if (!Array.isArray(state.people)) problems.push('The people list is missing or not a list.')
  if (!Array.isArray(state.sessions)) problems.push('The gatherings list is missing or not a list.')
  if (problems.length > 0) return { ok: false, problems }

  // --- people -------------------------------------------------------------
  const ids = new Set<string>()
  const duplicateIds = new Set<string>()
  let namelessPeople = 0

  for (const person of state.people) {
    if (!isRecord(person) || typeof person['id'] !== 'string' || person['id'] === '') {
      problems.push('At least one person has no id. The file is corrupt.')
      break
    }
    const id = person['id']
    if (ids.has(id)) duplicateIds.add(id)
    ids.add(id)
    if (typeof person['name'] !== 'string' || person['name'].trim() === '') namelessPeople++
  }

  if (duplicateIds.size > 0) {
    problems.push(
      `${duplicateIds.size} people share an id. Restoring would mix their attendance together.`,
    )
  }

  // --- sessions and attendance -------------------------------------------
  const warnings: string[] = []
  const seenDates = new Set<string>()
  let attendanceRecords = 0
  let orphanRefs = 0
  let badDates = 0
  let duplicateDates = 0

  for (const session of state.sessions) {
    if (!isRecord(session)) {
      problems.push('At least one gathering is not a record. The file is corrupt.')
      break
    }
    const date = session['date']
    if (!isRealDate(date)) {
      badDates++
      continue
    }
    const dateStr = date
    if (seenDates.has(dateStr)) duplicateDates++
    seenDates.add(dateStr)

    const present = session['present']
    if (!Array.isArray(present)) {
      problems.push(`The gathering on ${dateStr} has no attendance list.`)
      continue
    }
    for (const record of present) {
      attendanceRecords++
      if (!isRecord(record) || typeof record['p'] !== 'string' || !ids.has(record['p'])) {
        orphanRefs++
      }
    }
  }

  if (badDates > 0) {
    problems.push(
      `${badDates} gatherings have a date that is not a real calendar date. Every attendance figure is computed from dates, so this cannot be restored.`,
    )
  }

  /**
   * Orphaned attendance is a warning rather than a refusal: the records are
   * counted in totals but belong to nobody, which is bad but recoverable, and
   * refusing would leave someone holding their only backup and no way in.
   * Data health will keep showing it until it is dealt with.
   */
  if (orphanRefs > 0) {
    warnings.push(
      `${orphanRefs} check-ins refer to somebody who is not in this file. They will be restored but will belong to nobody.`,
    )
  }
  if (duplicateDates > 0) {
    warnings.push(`${duplicateDates} dates appear more than once.`)
  }
  if (namelessPeople > 0) {
    warnings.push(`${namelessPeople} people have no name and will not be findable.`)
  }

  if (problems.length > 0) return { ok: false, problems }

  /**
   * The key that opens this file's own sealed records, and how many there are.
   *
   * Counted rather than assumed, because the two facts together are the only
   * way to tell a leader what they are about to lose. A file with 40 sealed
   * prayer requests and no key restores 40 records that nobody will ever read
   * again, on a device that cannot explain why — and the old backup format
   * never carried the key at all.
   */
  const keys = readKeyBundle(parsed['keys'])
  let sealed = 0
  for (const person of state.people) {
    if (typeof person.notes === 'string' && isEncrypted(person.notes)) sealed++
  }
  if (Array.isArray(state.prayers)) {
    for (const prayer of state.prayers) {
      if (typeof prayer.text === 'string' && isEncrypted(prayer.text)) sealed++
      if (Array.isArray(prayer.notes)) {
        for (const note of prayer.notes) {
          if (typeof note.text === 'string' && isEncrypted(note.text)) sealed++
        }
      }
    }
  }

  if (sealed > 0 && !keys) {
    warnings.push(
      `${sealed} prayer requests and notes in this file are sealed, but the file does not contain the key that opens them. Restoring will keep them, and nobody will ever be able to read them. A backup taken by an older version of the app never included the key — take a fresh one from the tablet that can still read them, if there is one.`,
    )
  }

  const dates = [...seenDates].sort()
  const exportedAt = parsed['exportedAt']

  return {
    ok: true,
    state,
    warnings,
    keys,
    summary: {
      people: state.people.length,
      sessions: state.sessions.length,
      attendanceRecords,
      prayers: Array.isArray(state.prayers) ? state.prayers.length : 0,
      leaders: Array.isArray(state.leaders) ? state.leaders.length : 0,
      earliest: dates[0] ?? null,
      latest: dates[dates.length - 1] ?? null,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: typeof exportedAt === 'string' ? exportedAt : null,
      hasKeys: keys !== null,
      sealedRecords: sealed,
      migrations,
    },
  }
}

/** The sentence a leader reads before deciding. Counts, not reassurance. */
export function describeBackup(summary: BackupSummary): string {
  const span =
    summary.earliest && summary.latest
      ? `${summary.earliest} to ${summary.latest}`
      : 'no gatherings'
  return [
    `${summary.people} people`,
    `${summary.sessions} gatherings (${span})`,
    `${summary.attendanceRecords} check-ins`,
    `${summary.prayers} prayer requests`,
    `${summary.leaders} leader accounts`,
  ].join('\n')
}
