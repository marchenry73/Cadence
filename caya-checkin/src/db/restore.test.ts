import { describe, expect, it } from 'vitest'
import { checkBackup, describeBackup } from './restore'
import { backupJson } from '../export/csvOut'
import { DEFAULT_SETTINGS } from '../store/types'
import type { StoreState } from '../store/types'

/** A minimal live state for exercising backupJson directly. */
function stateForBackup(): StoreState {
  return {
    people: [],
    sessions: [],
    prayers: [],
    leaders: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}
import { SCHEMA_VERSION } from '../store/types'

/** A minimal but valid schema-5 backup. */
function backup(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    app: 'caya-checkin',
    exportedAt: '2026-09-11T12:00:00.000Z',
    schemaVersion: SCHEMA_VERSION,
    people: [
      {
        id: 'a',
        name: 'Ada Lovelace',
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
        firstSeen: '2026-08-19',
        archived: false,
        followups: [],
        snoozedUntil: '',
      },
    ],
    sessions: [
      {
        id: 's1',
        date: '2026-08-19',
        label: '',
        note: '',
        present: [{ p: 'a', t: 0, op: '2026-08-19:a', by: '', src: 'imported' }],
      },
    ],
    prayers: [],
    leaders: [],
    settings: { schemaVersion: SCHEMA_VERSION, meetingDays: [3], specialDates: [], correctionDates: [] },
    ...over,
  })
}

describe('a good backup passes and describes itself', () => {
  it('accepts a valid file', () => {
    const result = checkBackup(backup())
    expect(result.ok).toBe(true)
  })

  it('counts what is actually in it, so the confirmation is not a guess', () => {
    const result = checkBackup(backup())
    if (!result.ok) throw new Error(result.problems.join('; '))
    expect(result.summary.people).toBe(1)
    expect(result.summary.sessions).toBe(1)
    expect(result.summary.attendanceRecords).toBe(1)
    expect(result.summary.earliest).toBe('2026-08-19')
    expect(result.summary.latest).toBe('2026-08-19')
  })

  it('names the migrations it would run', () => {
    const old = JSON.parse(backup()) as Record<string, unknown>
    old['schemaVersion'] = 3
    const result = checkBackup(JSON.stringify(old))
    if (!result.ok) throw new Error(result.problems.join('; '))
    expect(result.summary.migrations.length).toBeGreaterThan(0)
  })

  it('writes a summary a volunteer can read', () => {
    const result = checkBackup(backup())
    if (!result.ok) throw new Error('should have passed')
    const text = describeBackup(result.summary)
    expect(text).toContain('1 people')
    expect(text).toContain('2026-08-19')
  })
})

describe('a bad backup is refused before anything is written', () => {
  it('refuses text that is not JSON', () => {
    const result = checkBackup('this is not json')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.problems[0]).toContain('not valid JSON')
  })

  it('refuses a JSON array', () => {
    expect(checkBackup('[1,2,3]').ok).toBe(false)
  })

  it('refuses a file from a newer app rather than mangling it', () => {
    const result = checkBackup(backup({ schemaVersion: SCHEMA_VERSION + 1 }))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.problems[0]).toContain('newer version')
  })

  it('refuses a file with no people list', () => {
    const result = checkBackup(backup({ people: 'nope' }))
    expect(result.ok).toBe(false)
  })

  it('refuses two people sharing an id, which would merge their attendance', () => {
    const one = JSON.parse(backup()) as { people: Array<Record<string, unknown>> }
    one.people.push({ ...one.people[0], name: 'Adam Lovelace' })
    const result = checkBackup(JSON.stringify(one))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.problems.join(' ')).toContain('share an id')
  })

  it('refuses a date that is not a real calendar date', () => {
    // 31 February parses in some date libraries and silently becomes March.
    const bad = JSON.parse(backup()) as { sessions: Array<Record<string, unknown>> }
    bad.sessions[0]!['date'] = '2026-02-31'
    const result = checkBackup(JSON.stringify(bad))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.problems.join(' ')).toContain('not a real calendar date')
  })

  it('refuses a date that is merely shaped like one', () => {
    const bad = JSON.parse(backup()) as { sessions: Array<Record<string, unknown>> }
    bad.sessions[0]!['date'] = '2026-13-01'
    expect(checkBackup(JSON.stringify(bad)).ok).toBe(false)
  })
})

describe('recoverable problems warn rather than block', () => {
  /**
   * Someone holding their only backup must not be locked out of it over
   * something the app can live with. These come back as warnings the leader
   * reads before confirming, and Data Health keeps showing them afterwards.
   */
  it('warns about attendance pointing at nobody', () => {
    const orphan = JSON.parse(backup()) as {
      sessions: Array<{ present: Array<Record<string, unknown>> }>
    }
    orphan.sessions[0]!.present.push({ p: 'ghost', t: 0, op: 'x', by: '', src: 'imported' })
    const result = checkBackup(JSON.stringify(orphan))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.warnings.join(' ')).toContain('belong to nobody')
  })

  it('warns about a person with no name', () => {
    const nameless = JSON.parse(backup()) as { people: Array<Record<string, unknown>> }
    nameless.people[0]!['name'] = '   '
    const result = checkBackup(JSON.stringify(nameless))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.warnings.join(' ')).toContain('no name')
  })

  it('warns about a date recorded twice', () => {
    const dupe = JSON.parse(backup()) as { sessions: Array<Record<string, unknown>> }
    dupe.sessions.push({ ...dupe.sessions[0], id: 's2' })
    const result = checkBackup(JSON.stringify(dupe))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.warnings.join(' ')).toContain('more than once')
  })

  it('says nothing about a clean file', () => {
    const result = checkBackup(backup())
    if (!result.ok) throw new Error('should have passed')
    expect(result.warnings).toEqual([])
  })
})

describe('a backup can open its own sealed records', () => {
  /**
   * The gap this closes: prayer requests and leader notes are stored sealed,
   * and the only thing that opens them is a key living in one row on one
   * tablet. The backup never carried it, so restoring onto a new device
   * produced every sealed record as text nobody could ever read — and nothing
   * said so. keyStore.ts even claimed the key "does go into the JSON backup".
   */
  const KEYS = {
    publicKey: 'cHVibGlj',
    wrappedPrivateKey: 'd3JhcHBlZA==',
    wrapIv: 'aXY=',
    salt: 'c2FsdA==',
  }

  const sealed = (over: Record<string, unknown> = {}): string => {
    const base = JSON.parse(backup()) as Record<string, unknown>
    const people = base['people'] as Array<Record<string, unknown>>
    people[0]!['notes'] = 'enc.v1:sealedblob'
    base['prayers'] = [
      {
        id: 'pr1',
        pid: 'a',
        name: 'Ada',
        at: 1_756_000_000_000,
        text: 'enc.v1:anotherblob',
        status: 'open',
        by: '',
        notes: [{ at: 1_756_000_000_000, text: 'enc.v1:athirdblob', by: '' }],
      },
    ]
    return JSON.stringify({ ...base, ...over })
  }

  it('carries the key through when the file has one', () => {
    const result = checkBackup(sealed({ keys: KEYS }))
    if (!result.ok) throw new Error(result.problems.join('; '))
    expect(result.keys).toEqual(KEYS)
    expect(result.summary.hasKeys).toBe(true)
  })

  it('counts every sealed record so the warning can be specific', () => {
    const result = checkBackup(sealed({ keys: KEYS }))
    if (!result.ok) throw new Error('should have passed')
    // One leader note, one prayer, one prayer note.
    expect(result.summary.sealedRecords).toBe(3)
  })

  it('warns loudly when sealed records arrive with no key', () => {
    const result = checkBackup(sealed())
    if (!result.ok) throw new Error('should have passed')
    expect(result.keys).toBeNull()
    expect(result.summary.hasKeys).toBe(false)
    expect(result.warnings.join(' ')).toContain('nobody will ever be able to read them')
  })

  it('says nothing about keys when nothing is sealed', () => {
    const result = checkBackup(backup())
    if (!result.ok) throw new Error('should have passed')
    expect(result.summary.sealedRecords).toBe(0)
    expect(result.warnings.join(' ')).not.toContain('sealed')
  })

  it('treats a half-written key bundle as no key at all', () => {
    // Worse than absent: it would look restorable and still open nothing.
    const result = checkBackup(sealed({ keys: { publicKey: 'x', salt: 'y' } }))
    if (!result.ok) throw new Error('should have passed')
    expect(result.keys).toBeNull()
    expect(result.warnings.join(' ')).toContain('does not contain the key')
  })

  it('treats an empty string in the bundle as no key', () => {
    const result = checkBackup(sealed({ keys: { ...KEYS, wrappedPrivateKey: '' } }))
    if (!result.ok) throw new Error('should have passed')
    expect(result.keys).toBeNull()
  })
})

describe('the backup file actually contains the key', () => {
  it('writes it alongside the data', () => {
    const keys = {
      publicKey: 'cHVibGlj',
      wrappedPrivateKey: 'd3JhcHBlZA==',
      wrapIv: 'aXY=',
      salt: 'c2FsdA==',
    }
    const text = backupJson(stateForBackup(), keys)
    const parsed = JSON.parse(text) as Record<string, unknown>
    expect(parsed['keys']).toEqual(keys)
  })

  it('writes null rather than omitting it when encryption is off', () => {
    const parsed = JSON.parse(backupJson(stateForBackup())) as Record<string, unknown>
    expect(parsed['keys']).toBeNull()
  })

  it('round-trips: what backupJson writes, checkBackup can read', () => {
    const keys = {
      publicKey: 'cHVibGlj',
      wrappedPrivateKey: 'd3JhcHBlZA==',
      wrapIv: 'aXY=',
      salt: 'c2FsdA==',
    }
    const result = checkBackup(backupJson(stateForBackup(), keys))
    if (!result.ok) throw new Error(result.problems.join('; '))
    expect(result.keys).toEqual(keys)
  })
})
