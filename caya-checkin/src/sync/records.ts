import type { Attendance, Leader, Person, Prayer, Session, Settings, StoreState } from '../store/types'

/**
 * The app's data, cut into the pieces that travel between devices.
 *
 * The store is one object; the online copy is one row per piece. How it is cut
 * decides what two devices can change at the same time without one silently
 * undoing the other, so the cuts are deliberate:
 *
 * - A CHECK-IN is its own piece, keyed by date and person. Both the tablet and
 *   the iPad can check people in on the same Wednesday and every check-in
 *   survives. Stored inside the night's session as a list, the two lists would
 *   have overwritten each other and whichever device synced second would have
 *   erased the other's arrivals.
 * - A SESSION is keyed by DATE, not by its id. Each device makes up its own id
 *   when the first person checks in, so two devices would otherwise create two
 *   different Wednesdays for the same night.
 * - SETTINGS are split field by field, so setting tonight's away leader on one
 *   device does not undo a group renamed on the other.
 *
 * Everything else — a person, a prayer request, a leader — is one piece each.
 */

export type Kind = 'person' | 'att' | 'session' | 'prayer' | 'leader' | 'setting' | 'keys'

/** "kind/id", the key a piece is known by everywhere. */
export type RecordKey = string

export const keyOf = (kind: Kind, id: string): RecordKey => `${kind}/${id}`

export function splitKey(key: RecordKey): { kind: Kind; id: string } {
  const at = key.indexOf('/')
  return { kind: key.slice(0, at) as Kind, id: key.slice(at + 1) }
}

/**
 * JSON with its keys sorted, so the same data always produces the same text.
 * Comparing text is how a change is noticed; without a stable order, data that
 * had not changed would look changed after every round trip and be sent back
 * and forth for ever.
 */
export function canonical(value: unknown): string {
  return JSON.stringify(sortDeep(value))
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k]
      if (v !== undefined) out[k] = sortDeep(v)
    }
    return out
  }
  return value
}

/** Settings that are about this tablet rather than about the ministry. */
const LOCAL_SETTINGS = new Set<string>(['schemaVersion'])

interface SessionMeta {
  date: string
  label: string
  note: string
}

type AttendanceData = Omit<Attendance, 'op'> & { date: string }

/** Every piece of the state, as canonical text by key. */
export function decompose(state: StoreState, keys: unknown): Map<RecordKey, string> {
  const out = new Map<RecordKey, string>()

  for (const p of state.people) out.set(keyOf('person', p.id), canonical(p))
  for (const p of state.prayers) out.set(keyOf('prayer', p.id), canonical(p))
  for (const l of state.leaders) out.set(keyOf('leader', l.id), canonical(l))

  for (const s of state.sessions) {
    const meta: SessionMeta = { date: s.date, label: s.label, note: s.note }
    out.set(keyOf('session', s.date), canonical(meta))
    for (const a of s.present) {
      const data: AttendanceData = { date: s.date, p: a.p, t: a.t, by: a.by, src: a.src }
      out.set(keyOf('att', `${s.date}|${a.p}`), canonical(data))
    }
  }

  for (const [field, value] of Object.entries(state.settings)) {
    if (LOCAL_SETTINGS.has(field)) continue
    out.set(keyOf('setting', field), canonical(value))
  }

  if (keys) out.set(keyOf('keys', 'bundle'), canonical(keys))
  return out
}

/** One piece arriving from the other device. `json` null means deleted. */
export interface Incoming {
  key: RecordKey
  json: string | null
}

/**
 * Fold pieces from the other device into this device's state.
 *
 * Pure: same state and same pieces, same answer. The reducer calls it, and the
 * sync engine calls it too to learn exactly what the state will look like, so
 * the two can never disagree about what "already in sync" means.
 *
 * Key-bundle pieces are ignored here; the key is not part of the store and is
 * handled by the engine, which refuses to replace a key already in use.
 */
export function applyRemote(state: StoreState, incoming: readonly Incoming[]): StoreState {
  if (incoming.length === 0) return state

  const people = new Map(state.people.map((p) => [p.id, p]))
  const prayers = new Map(state.prayers.map((p) => [p.id, p]))
  const leaders = new Map(state.leaders.map((l) => [l.id, l]))
  const settings: Record<string, unknown> = { ...state.settings }

  // Sessions are rebuilt from meta plus check-ins, both keyed by date.
  const meta = new Map<string, SessionMeta>()
  const ids = new Map<string, string>()
  const att = new Map<string, Attendance & { date: string }>()
  for (const s of state.sessions) {
    meta.set(s.date, { date: s.date, label: s.label, note: s.note })
    ids.set(s.date, s.id)
    for (const a of s.present) att.set(`${s.date}|${a.p}`, { ...a, date: s.date })
  }

  for (const { key, json } of incoming) {
    const { kind, id } = splitKey(key)
    const data = json === null ? null : (JSON.parse(json) as unknown)
    switch (kind) {
      case 'person':
        if (data === null) people.delete(id)
        else people.set(id, data as Person)
        break
      case 'prayer':
        if (data === null) prayers.delete(id)
        else prayers.set(id, data as Prayer)
        break
      case 'leader':
        if (data === null) leaders.delete(id)
        else leaders.set(id, data as Leader)
        break
      case 'setting':
        if (data !== null && !LOCAL_SETTINGS.has(id)) settings[id] = data
        break
      case 'session':
        if (data === null) meta.delete(id)
        else meta.set(id, data as SessionMeta)
        break
      case 'att': {
        if (data === null) {
          att.delete(id)
          break
        }
        const a = data as AttendanceData
        // The idempotency key is rebuilt the way the app builds it, so a
        // check-in that arrives from the other device is recognised as the
        // same one if this device then taps the same person.
        att.set(id, { p: a.p, t: a.t, by: a.by, src: a.src, date: a.date, op: `${a.date}:${a.p}` })
        break
      }
      case 'keys':
        break
    }
  }

  /**
   * A session exists only while somebody attended it. A night nobody came to
   * is an artefact — the app already deletes an emptied session, because one
   * phantom Wednesday resets every streak on the roster.
   */
  const byDate = new Map<string, Attendance[]>()
  for (const a of att.values()) {
    const list = byDate.get(a.date) ?? []
    list.push({ p: a.p, t: a.t, op: a.op, by: a.by, src: a.src })
    byDate.set(a.date, list)
  }

  const sessions: Session[] = [...byDate.entries()]
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([date, present]) => {
      const m = meta.get(date)
      return {
        id: ids.get(date) ?? `s-${date}`,
        date,
        label: m?.label ?? '',
        note: m?.note ?? '',
        present: present.sort((x, y) => x.t - y.t || x.p.localeCompare(y.p)),
      }
    })

  return {
    people: [...people.values()],
    sessions,
    prayers: [...prayers.values()],
    leaders: [...leaders.values()],
    settings: settings as unknown as Settings,
  }
}

/** How much real data a state holds. Used to decide the first sync safely. */
export function countOf(state: StoreState): { people: number; checkins: number } {
  return {
    people: state.people.length,
    checkins: state.sessions.reduce((n, s) => n + s.present.length, 0),
  }
}
