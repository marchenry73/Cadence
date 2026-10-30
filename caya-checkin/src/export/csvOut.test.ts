import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { attendanceCsv, backupJson, csvCell, filename, peopleCsv, slug, toCsv, download, savesViaShareSheet } from './csvOut'
import { DEFAULT_SETTINGS, SCHEMA_VERSION } from '../store/types'
import type { StoreState } from '../store/types'

function state(): StoreState {
  return {
    people: [
      {
        id: 'p1',
        name: 'Lovelace, Ada',
        preferred: 'Ada',
        phone: '555-0100',
        email: 'ada@example.com',
        birthday: '12-10',
        school: 'Uni',
        groupId: 'g1',
        language: '',
        ministryLeader: false,
        tags: ['Serves'],
        notes: 'Said "hello" once',
        firstSeen: '2026-08-26',
        archived: false,
        followups: [],
        snoozedUntil: '',
      },
    ],
    sessions: [
      {
        id: 's1',
        date: '2026-08-26',
        label: '',
        note: '',
        present: [{ p: 'p1', t: 1_756_000_000_000, op: '2026-08-26:p1', by: 'l1', src: 'recorded' }],
      },
    ],
    prayers: [],
    leaders: [
      { id: 'l1', name: 'March', pinHash: 'h', pinSalt: 's', role: 'admin', active: true },
    ],
    settings: { ...DEFAULT_SETTINGS, group: 'CAYA', groups: [{ id: 'g1', name: 'Tuesday Guys', leaderId: '' }] },
  }
}

describe('csvCell', () => {
  it('leaves a plain value alone', () => {
    expect(csvCell('Ada')).toBe('Ada')
  })

  it('quotes a value containing a comma', () => {
    expect(csvCell('Lovelace, Ada')).toBe('"Lovelace, Ada"')
  })

  it('doubles embedded quotes', () => {
    expect(csvCell('Said "hi"')).toBe('"Said ""hi"""')
  })

  it('quotes a value containing a newline', () => {
    expect(csvCell('one\ntwo')).toBe('"one\ntwo"')
  })
})

describe('toCsv', () => {
  it('joins rows with CRLF', () => {
    expect(
      toCsv([
        ['a', 'b'],
        ['1', '2'],
      ]),
    ).toBe('a,b\r\n1,2')
  })
})

describe('slug and filename', () => {
  it('slugs a group name', () => {
    expect(slug('CAYA')).toBe('caya')
    expect(slug('Young Adults!')).toBe('young-adults')
    expect(slug('!!!')).toBe('group')
  })

  it('builds a dated filename', () => {
    expect(filename('CAYA', 'attendance')).toMatch(/^caya-attendance-\d{4}-\d{2}-\d{2}\.csv$/)
  })
})

describe('attendanceCsv', () => {
  it('writes one row per check-in with the header first', () => {
    const lines = attendanceCsv(state()).split('\r\n')
    expect(lines[0]).toContain('Group,Date,Day,Name')
    expect(lines).toHaveLength(2)
  })

  it('escapes a name containing a comma so the columns stay aligned', () => {
    expect(attendanceCsv(state())).toContain('"Lovelace, Ada"')
  })

  it('marks the first time somebody came', () => {
    expect(attendanceCsv(state()).split('\r\n')[1]).toContain(',yes,')
  })

  it('records who took the check-in', () => {
    expect(attendanceCsv(state())).toContain('March')
  })
})

describe('peopleCsv', () => {
  it('includes the derived attendance figures', () => {
    const lines = peopleCsv(state()).split('\r\n')
    expect(lines[0]).toContain('Current streak')
    expect(lines[1]).toContain('Tuesday Guys')
  })

  it('escapes quotes inside notes', () => {
    expect(peopleCsv(state())).toContain('"Said ""hello"" once"')
  })
})

describe('backupJson', () => {
  it('round-trips through JSON with everything in it', () => {
    const parsed: unknown = JSON.parse(backupJson(state()))
    const backup = parsed as Record<string, unknown>
    expect(backup['app']).toBe('caya-checkin')
    expect(backup['schemaVersion']).toBe(SCHEMA_VERSION)
    expect((backup['people'] as unknown[]).length).toBe(1)
    expect((backup['sessions'] as unknown[]).length).toBe(1)
    expect((backup['leaders'] as unknown[]).length).toBe(1)
  })

  it('never contains a plain-text passcode, only the derivation', () => {
    const text = backupJson(state())
    expect(text).toContain('pinHash')
    expect(text).not.toContain('"pin"')
  })
})

describe('saving a file actually saves one', () => {
  /**
   * The bug this covers: an Android WebView ignores an anchor with a download
   * attribute completely. No file, no error. Every CSV and every backup taken
   * on the tablet silently did nothing, while Setup told leaders backups were
   * their only protection.
   */
  const bridgeCalls: Array<{ base64: string; name: string; mime: string }> = []

  beforeEach(() => {
    bridgeCalls.length = 0
  })

  afterEach(() => {
    delete (globalThis as Record<string, unknown>)['CayaExport']
  })

  function installBridge(): void {
    ;(globalThis as Record<string, unknown>)['CayaExport'] = {
      save: (base64: string, name: string, mime: string) => {
        bridgeCalls.push({ base64, name, mime })
      },
      available: () => true,
    }
  }

  it('hands the bytes to the app when running inside it', () => {
    installBridge()
    download('people.csv', 'Name\nAda', 'text/csv;charset=utf-8')
    expect(bridgeCalls).toHaveLength(1)
    expect(bridgeCalls[0]?.name).toBe('people.csv')
    // The charset is stripped: Android wants a bare MIME type for the share sheet.
    expect(bridgeCalls[0]?.mime).toBe('text/csv')
  })

  it('round-trips the text through base64 without mangling it', () => {
    installBridge()
    const text = 'Name\nDapheline Louis Désir\nMitchéla — "quoted", ok?\n日本語'
    download('x.csv', text)
    const sent = bridgeCalls[0]?.base64 ?? ''
    const back = new TextDecoder().decode(
      Uint8Array.from(atob(sent), (c) => c.charCodeAt(0)),
    )
    expect(back).toBe(text)
  })

  it('survives a file far larger than any single argument list', () => {
    installBridge()
    // A real backup is about two megabytes; naive btoa(String.fromCharCode(...bytes))
    // throws on input this size.
    const big = 'x'.repeat(300_000)
    expect(() => download('big.json', big)).not.toThrow()
    expect(bridgeCalls).toHaveLength(1)
  })

  it('reports that it shares rather than downloads inside the app', () => {
    installBridge()
    expect(savesViaShareSheet()).toBe(true)
  })

  it('falls back to a browser download when there is no app bridge', () => {
    /**
     * No bridge installed, so the anchor path must be taken. jsdom has no
     * object-URL support at all, so one is stood up here — the claim under test
     * is that the browser path runs and the native bridge is not used, not that
     * jsdom can write a file.
     */
    const url = URL as unknown as Record<string, unknown>
    const made: string[] = []
    url['createObjectURL'] = () => {
      made.push('blob:fake')
      return 'blob:fake'
    }
    url['revokeObjectURL'] = () => undefined

    try {
      expect(savesViaShareSheet()).toBe(false)
      download('people.csv', 'Name\nAda')
      expect(made).toHaveLength(1)
      expect(bridgeCalls).toEqual([])
    } finally {
      delete url['createObjectURL']
      delete url['revokeObjectURL']
    }
  })
})
