import { newId } from './id'
import { normaliseBirthday, parseAttendanceDate } from './dates'
import { nameKey } from '../store/reducer'
import { titleCaseName } from './names'
import type { Target } from './csv'
import type { Person, SmallGroup } from '../store/types'

/** One person, present on one date, reconstructed from a submission row. */
export interface AttendanceRecord {
  name: string
  date: string
}

export interface ImportPlan {
  people: Person[]
  /** Groups named in the file that do not exist yet. */
  newGroups: SmallGroup[]
  /** Tags named in the file that do not exist yet. */
  newTags: string[]
  skipped: number
  added: number
  /** Past attendance found in the file, if a date column was mapped. */
  attendance: AttendanceRecord[]
  /** Distinct dates in that attendance, oldest first. */
  dates: string[]
}

/**
 * Turns mapped rows into people, and — when a date column is mapped — into the
 * attendance those rows represent.
 *
 * A form export has one row per submission, so the same person appears once for
 * every night they came. People are deduplicated; attendance is not, because
 * that repetition *is* the history. Someone's firstSeen becomes their earliest
 * visit in the file rather than today, so a five-year regular does not import as
 * a brand-new face.
 *
 * Anything unreadable becomes empty rather than a guess: a wrong phone number is
 * worse than a missing one, and an invented gathering is worse than a gap.
 */
export function buildImport(
  rows: string[][],
  mapping: Target[],
  existing: readonly Person[],
  existingGroups: readonly SmallGroup[],
  existingTags: readonly string[],
  today: string,
): ImportPlan {
  const alreadyOnRoster = new Set(existing.map((p) => nameKey(p.name)))
  const groups = new Map(existingGroups.map((g) => [g.name.toLowerCase(), g]))
  const newGroups: SmallGroup[] = []
  const tagSet = new Set(existingTags.map((t) => t.toLowerCase()))
  const newTags: string[] = []

  const byKey = new Map<string, Person>()
  const attendance: AttendanceRecord[] = []
  const dateSet = new Set<string>()
  let skipped = 0

  for (const row of rows) {
    const pick = (target: Target): string => {
      const index = mapping.indexOf(target)
      return index === -1 ? '' : (row[index] ?? '').trim()
    }

    const full = pick('name')
    const first = pick('first')
    const last = pick('last')
    const name = titleCaseName(full || [first, last].filter(Boolean).join(' '))
    if (!name) {
      skipped++
      continue
    }

    const key = nameKey(name)
    const attendedOn = parseAttendanceDate(pick('date'))

    // Attendance is recorded for everyone in the file, including people already
    // on the roster: their history is exactly what we came for.
    if (attendedOn) {
      attendance.push({ name, date: attendedOn })
      dateSet.add(attendedOn)
    }

    if (alreadyOnRoster.has(key)) {
      skipped++
      continue
    }

    const seenBefore = byKey.get(key)
    if (seenBefore) {
      // A second row for the same person only ever moves firstSeen earlier.
      if (attendedOn && attendedOn < seenBefore.firstSeen) {
        seenBefore.firstSeen = attendedOn
      }
      skipped++
      continue
    }

    const groupName = pick('group')
    let groupId = ''
    if (groupName) {
      const found = groups.get(groupName.toLowerCase())
      if (found) {
        groupId = found.id
      } else {
        const created: SmallGroup = { id: newId(), name: groupName, leaderId: '' }
        groups.set(groupName.toLowerCase(), created)
        newGroups.push(created)
        groupId = created.id
      }
    }

    // Tags can be separated by a comma, semicolon or pipe depending on the export.
    const tags = mapping
      .map((target, i) => (target === 'tags' ? (row[i] ?? '') : ''))
      .join(';')
      .split(/[;,|]/)
      .map((t) => t.trim())
      .filter(Boolean)

    for (const tag of tags) {
      if (!tagSet.has(tag.toLowerCase())) {
        tagSet.add(tag.toLowerCase())
        newTags.push(tag)
      }
    }

    byKey.set(key, {
      id: newId(),
      name,
      preferred: titleCaseName(pick('preferred')),
      phone: pick('phone'),
      email: pick('email'),
      birthday: normaliseBirthday(pick('birthday')),
      school: pick('school'),
      groupId,
      language: '',
      ministryLeader: false,
      tags,
      notes: pick('notes'),
      firstSeen: attendedOn || today,
      archived: false,
      followups: [],
      snoozedUntil: '',
    })
  }

  const people = [...byKey.values()]
  return {
    people,
    newGroups,
    newTags,
    skipped,
    added: people.length,
    attendance,
    dates: [...dateSet].sort(),
  }
}
