import {
  attendedCount,
  currentStreak,
  lastSeen,
  missedRun,
  sessionsAsc,
  statusOf,
} from '../store/derive'
import { dayName, todayISO } from '../lib/dates'
import { isEncrypted } from '../lib/crypto/secretbox'
import type { StoreState } from '../store/types'
import type { KeyBundle } from '../lib/crypto/secretbox'

/** Quotes only when it has to, and doubles any quote inside the value. */
export function csvCell(value: string | number | boolean): string {
  const text = String(value ?? '')
  if (/[",\r\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"'
  return text
}

export function toCsv(rows: Array<Array<string | number | boolean>>): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
}

export function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'group'
  )
}

export function filename(group: string, kind: string, ext = 'csv'): string {
  return `${slug(group)}-${kind}-${todayISO()}.${ext}`
}

export function attendanceCsv(state: StoreState): string {
  const rows: Array<Array<string | number | boolean>> = [
    [
      'Group',
      'Date',
      'Day',
      'Name',
      'Goes by',
      'First time',
      'Status',
      'Phone',
      'Email',
      'Small group',
      'Tags',
      'Check-in time',
      'Recorded by',
    ],
  ]

  for (const session of sessionsAsc(state.sessions)) {
    for (const entry of session.present) {
      const person = state.people.find((p) => p.id === entry.p)
      if (!person) continue
      const group = state.settings.groups.find((g) => g.id === person.groupId)
      rows.push([
        state.settings.group,
        session.date,
        dayName(session.date),
        person.name,
        person.preferred,
        person.firstSeen === session.date ? 'yes' : 'no',
        statusOf(state.sessions, person),
        person.phone,
        person.email,
        group?.name ?? '',
        person.tags.join('; '),
        new Date(entry.t).toLocaleTimeString(),
        state.leaders.find((l) => l.id === entry.by)?.name ?? '',
      ])
    }
  }
  return toCsv(rows)
}

export function peopleCsv(state: StoreState): string {
  const total = state.sessions.length
  const rows: Array<Array<string | number | boolean>> = [
    [
      'Name',
      'Goes by',
      'Status',
      'Phone',
      'Email',
      'Birthday',
      'School or work',
      'Small group',
      'Tags',
      'First seen',
      'Last seen',
      'Attended',
      'Total gatherings',
      'Current streak',
      'Missed in a row',
      'Notes',
      'Archived',
    ],
  ]

  for (const person of state.people) {
    const group = state.settings.groups.find((g) => g.id === person.groupId)
    rows.push([
      person.name,
      person.preferred,
      statusOf(state.sessions, person),
      person.phone,
      person.email,
      person.birthday,
      person.school,
      group?.name ?? '',
      person.tags.join('; '),
      person.firstSeen,
      lastSeen(state.sessions, person.id) ?? '',
      attendedCount(state.sessions, person.id),
      total,
      currentStreak(state.sessions, person.id),
      missedRun(state.sessions, person),
      person.notes,
      person.archived ? 'yes' : 'no',
    ])
  }
  return toCsv(rows)
}

export function followupsCsv(state: StoreState): string {
  const rows: Array<Array<string | number | boolean>> = [['Name', 'Date', 'Note', 'Logged by']]
  for (const person of state.people) {
    for (const entry of [...person.followups].sort((a, b) => a.at - b.at)) {
      rows.push([
        person.name,
        new Date(entry.at).toISOString().slice(0, 10),
        entry.note,
        state.leaders.find((l) => l.id === entry.by)?.name ?? '',
      ])
    }
  }
  return toCsv(rows)
}

/**
 * Prayer requests, decrypted.
 *
 * The confirmation before this export promises "plain, readable form", and for
 * a long time the file contained ciphertext instead — so a leader who agreed to
 * that warning got an unreadable file, and one who did not have the key got no
 * warning that anything was missing. Whoever calls this passes a decrypt
 * function; a request that will not open says so in the cell rather than
 * exporting a blob of base64.
 */
export async function prayerCsvDecrypted(
  state: StoreState,
  decrypt: (value: string) => Promise<string>,
): Promise<string> {
  const rows: Array<Array<string | number | boolean>> = [
    ['Name', 'Date', 'Request', 'Status', 'Marked by', 'Notes'],
  ]
  for (const prayer of [...state.prayers].sort((a, b) => a.at - b.at)) {
    const person = state.people.find((p) => p.id === prayer.pid)
    const open = async (value: string): Promise<string> => {
      if (!isEncrypted(value)) return value
      const text = await decrypt(value)
      return text === '' ? '[locked — unlock with the group passphrase first]' : text
    }
    const notes: string[] = []
    for (const n of prayer.notes) notes.push(await open(n.text))
    rows.push([
      person?.name ?? prayer.name,
      new Date(prayer.at).toISOString().slice(0, 10),
      await open(prayer.text),
      prayer.status,
      state.leaders.find((l) => l.id === prayer.by)?.name ?? '',
      notes.join(' | '),
    ])
  }
  return toCsv(rows)
}

export function prayerCsv(state: StoreState): string {
  const rows: Array<Array<string | number | boolean>> = [
    ['Name', 'Date', 'Request', 'Status', 'Marked by', 'Notes'],
  ]
  for (const prayer of [...state.prayers].sort((a, b) => a.at - b.at)) {
    const person = state.people.find((p) => p.id === prayer.pid)
    rows.push([
      person?.name ?? prayer.name,
      new Date(prayer.at).toISOString().slice(0, 10),
      prayer.text,
      prayer.status,
      state.leaders.find((l) => l.id === prayer.by)?.name ?? '',
      prayer.notes.map((n) => n.text).join(' | '),
    ])
  }
  return toCsv(rows)
}

/**
 * A backup that can actually be restored.
 *
 * Leader passcode hashes are kept so a restored device still has working
 * sign-ins; they are derivations, never the passcodes themselves.
 *
 * The encryption key bundle has to be in here. Prayer requests and leader notes
 * are stored sealed, and the only thing that can open them is the private key —
 * which lives in one row of one table on one tablet. A backup without it
 * restores every sealed record as permanently unreadable text, on a device that
 * cannot tell you why. keyStore.ts claimed for weeks that the bundle "does go
 * into the JSON backup"; it did not.
 *
 * Including it is safe and is the point of the design: the private key in the
 * bundle is itself encrypted with a key derived from the group passphrase, so
 * the file is useless to anyone without it. Anybody holding the backup already
 * holds the ciphertext; adding the wrapped key gives them nothing they could
 * not already see, and gives a legitimate restore the one thing it needs.
 */
export function backupJson(state: StoreState, keys: KeyBundle | null = null): string {
  return JSON.stringify(
    {
      app: 'caya-checkin',
      exportedAt: new Date().toISOString(),
      schemaVersion: state.settings.schemaVersion,
      people: state.people,
      sessions: state.sessions,
      prayers: state.prayers,
      leaders: state.leaders,
      settings: state.settings,
      /** Null when encryption was never switched on. */
      keys,
    },
    null,
    2,
  )
}

/** Saves text as a file without a network round trip. */
/** The bridge MainActivity installs. Absent in an ordinary browser. */
interface NativeExport {
  save: (base64: string, name: string, mime: string) => void
  available: () => boolean
}

function nativeExport(): NativeExport | null {
  const bridge = (globalThis as { CayaExport?: NativeExport }).CayaExport
  if (!bridge || typeof bridge.save !== 'function') return null
  return bridge
}

/** UTF-8 safe base64. btoa alone mangles any name that is not plain ASCII. */
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  // Chunked so a two-megabyte backup does not blow the argument limit.
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

/**
 * Save text as a file, without a network round trip.
 *
 * An Android WebView does not download anything. Building a blob, making an
 * anchor with a download attribute and clicking it — which is what this did —
 * produces no file, no error and no sign that anything went wrong. Every CSV
 * export silently did nothing on the tablet, and so did the backup button,
 * while the Setup screen went on telling leaders that downloading a backup was
 * their only real protection.
 *
 * Inside the app the bytes now go to MainActivity, which writes the file and
 * opens the share sheet. In a browser the anchor is still correct, so that path
 * stays.
 */
export function download(name: string, text: string, mime = 'text/csv;charset=utf-8'): void {
  const bridge = nativeExport()
  if (bridge) {
    bridge.save(toBase64(text), name, mime.split(';')[0] ?? 'text/plain')
    return
  }

  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  // Revoking immediately can cancel the save in some browsers, so give it a beat.
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/**
 * Whether saving a file will actually produce one.
 *
 * Used so a screen can say "shared to wherever you choose" in the app and
 * "downloaded" in a browser, rather than promising the wrong thing.
 */
export function canSaveFiles(): boolean {
  return nativeExport() !== null || typeof URL.createObjectURL === 'function'
}

/** True when a save opens the Android share sheet rather than downloading. */
export function savesViaShareSheet(): boolean {
  return nativeExport() !== null
}
