import { applyRemote } from '../sync/records'
import type { Incoming } from '../sync/records'
import { checkInOp, newId } from '../lib/id'
import { todayISO } from '../lib/dates'
import { DEFAULT_SETTINGS } from './types'
import type {
  Followup,
  ISODate,
  Leader,
  LeaderRole,
  Person,
  Prayer,
  PrayerStatus,
  Session,
  StoreState,
  Timestamp,
  TimeSource,
} from './types'

export const EMPTY_STATE: StoreState = {
  people: [],
  sessions: [],
  prayers: [],
  leaders: [],
  settings: { ...DEFAULT_SETTINGS },
}

export type Action =
  | { type: 'hydrate'; state: StoreState }
  | {
      type: 'addPerson'
      id: string
      name: string
      phone: string
      email: string
      firstSeen: ISODate
      /** A guest is given a small group as they arrive. Omitted means none. */
      groupId?: string
    }
  | {
      type: 'checkIn'
      personId: string
      date: ISODate
      at: Timestamp
      by: string
      /** Omitted means a live tap at the door. */
      src?: TimeSource
    }
  | { type: 'undoCheckIn'; personId: string; date: ISODate }
  | {
      type: 'addPrayer'
      id: string
      pid: string
      name: string
      text: string
      at: Timestamp
      by: string
    }
  | { type: 'setSettings'; settings: Partial<StoreState['settings']> }
  | { type: 'updatePerson'; id: string; patch: Partial<Person> }
  | {
      type: 'togglePresent'
      personId: string
      date: ISODate
      at: Timestamp
      by: string
      src?: TimeSource
    }
  | { type: 'logFollowup'; personId: string; entry: Followup }
  | { type: 'setArchived'; id: string; archived: boolean }
  | { type: 'deletePerson'; id: string }
  | { type: 'setPrayerStatus'; id: string; status: PrayerStatus; by: string }
  | { type: 'addPrayerNote'; id: string; at: Timestamp; text: string; by: string }
  | { type: 'deletePrayer'; id: string }
  | { type: 'addLeader'; leader: Leader }
  | { type: 'updateLeader'; id: string; patch: Partial<Leader> }
  | { type: 'deleteLeader'; id: string }
  | { type: 'addGroup'; id: string; name: string }
  | { type: 'removeGroup'; id: string }
  | { type: 'addTag'; name: string }
  | { type: 'removeTag'; name: string }
  | { type: 'importPeople'; people: Person[] }
  | { type: 'importAttendance'; records: Array<{ name: string; date: ISODate }> }
  | { type: 'mergePeople'; keepId: string; mergeId: string }
  | { type: 'setFirstSeen'; id: string; firstSeen: ISODate }
  | { type: 'setSessionNote'; date: ISODate; note: string }
  | { type: 'replaceAll'; state: StoreState }
  /**
   * Changes arriving from another device. Folded in against whatever the state
   * is at that moment, inside the reducer, so an edit made on this device while
   * the changes were on their way is never overwritten by a stale copy.
   */
  | { type: 'mergeRemote'; incoming: Incoming[] }

/** Case-insensitive, whitespace-insensitive name key. The uniqueness rule uses this. */
export function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function findByName(people: readonly Person[], name: string): Person | undefined {
  const key = nameKey(name)
  return people.find((p) => nameKey(p.name) === key)
}

function blankPerson(over: Partial<Person> & { id: string; name: string }): Person {
  return {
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
    firstSeen: todayISO(),
    archived: false,
    followups: [],
    snoozedUntil: '',
    ...over,
  }
}

/** Returns the session for a date, creating it if this is the first check-in. */
function withSession(sessions: readonly Session[], date: ISODate): Session[] {
  if (sessions.some((s) => s.date === date)) return [...sessions]
  return [...sessions, { id: newId(), date, label: '', note: '', present: [] }]
}

export function reducer(state: StoreState, action: Action): StoreState {
  switch (action.type) {
    case 'hydrate':
      return action.state

    case 'addPerson': {
      if (findByName(state.people, action.name)) return state
      const person = blankPerson({
        id: action.id,
        name: action.name.trim().replace(/\s+/g, ' '),
        phone: action.phone,
        email: action.email,
        firstSeen: action.firstSeen,
        groupId: action.groupId ?? '',
      })
      return { ...state, people: [...state.people, person] }
    }

    case 'checkIn': {
      const sessions = withSession(state.sessions, action.date)
      const op = checkInOp(action.personId, action.date)
      return {
        ...state,
        sessions: sessions.map((session) => {
          if (session.date !== action.date) return session
          // The idempotency key is what makes a double tap harmless.
          if (session.present.some((a) => a.op === op)) return session
          return {
            ...session,
            present: [
              ...session.present,
              { p: action.personId, t: action.at, op, by: action.by, src: action.src ?? 'recorded' },
            ],
          }
        }),
      }
    }

    case 'undoCheckIn': {
      const updated = state.sessions.map((session) =>
        session.date === action.date
          ? { ...session, present: session.present.filter((a) => a.p !== action.personId) }
          : session,
      )
      return {
        ...state,
        /**
         * A gathering nobody attended is an artefact, not a record. Checking
         * someone in creates the session; undoing it used to leave an empty one
         * behind, and because streaks and "missed in a row" count back from the
         * newest gathering, one phantom session silently reset every single
         * person's streak to zero and showed the whole roster as having missed a
         * week they had not.
         */
        sessions: updated.filter((session) => session.present.length > 0),
      }
    }

    case 'addPrayer': {
      const prayer: Prayer = {
        id: action.id,
        pid: action.pid,
        name: action.name,
        at: action.at,
        text: action.text,
        status: 'open',
        by: action.by,
        notes: [],
      }
      return { ...state, prayers: [...state.prayers, prayer] }
    }

    case 'setSettings':
      return { ...state, settings: { ...state.settings, ...action.settings } }

    case 'updatePerson': {
      // Renaming onto an existing name is rejected here rather than in the UI, so
      // no path into the store can create two people with the same name.
      if (action.patch.name !== undefined) {
        const clash = findByName(state.people, action.patch.name)
        if (clash && clash.id !== action.id) return state
      }
      return {
        ...state,
        people: state.people.map((p) => (p.id === action.id ? { ...p, ...action.patch } : p)),
      }
    }

    case 'togglePresent': {
      const session = state.sessions.find((s) => s.date === action.date)
      const isHere = session?.present.some((a) => a.p === action.personId) ?? false
      return isHere
        ? reducer(state, { type: 'undoCheckIn', personId: action.personId, date: action.date })
        : reducer(state, {
            type: 'checkIn',
            personId: action.personId,
            date: action.date,
            at: action.at,
            by: action.by,
            ...(action.src ? { src: action.src } : {}),
          })
    }

    case 'logFollowup':
      return {
        ...state,
        people: state.people.map((p) =>
          p.id === action.personId ? { ...p, followups: [...p.followups, action.entry] } : p,
        ),
      }

    case 'setArchived':
      return {
        ...state,
        people: state.people.map((p) =>
          p.id === action.id ? { ...p, archived: action.archived } : p,
        ),
      }

    case 'deletePerson':
      // Their prayer requests and follow-ups go with them. The follow-up log lives
      // on the person record, so removing the person removes it.
      return {
        ...state,
        people: state.people.filter((p) => p.id !== action.id),
        prayers: state.prayers.filter((pr) => pr.pid !== action.id),
        /**
         * Deleting the last person who attended a gathering deletes the
         * gathering. An empty session still counts as a night the group met, so
         * every streak breaks against it and everyone's "missed in a row" grows
         * by one — a whole roster silently reset by removing one guest, or by
         * undoing an import that created sessions of its own.
         */
        sessions: state.sessions
          .map((s) => ({ ...s, present: s.present.filter((a) => a.p !== action.id) }))
          .filter((s) => s.present.length > 0),
      }

    case 'setPrayerStatus':
      return {
        ...state,
        prayers: state.prayers.map((pr) =>
          pr.id === action.id ? { ...pr, status: action.status, by: action.by } : pr,
        ),
      }

    case 'addPrayerNote':
      return {
        ...state,
        prayers: state.prayers.map((pr) =>
          pr.id === action.id
            ? { ...pr, notes: [...pr.notes, { at: action.at, text: action.text, by: action.by }] }
            : pr,
        ),
      }

    case 'deletePrayer':
      return { ...state, prayers: state.prayers.filter((pr) => pr.id !== action.id) }

    case 'addLeader': {
      // The first leader added runs the place, so they are the admin.
      const role: LeaderRole = state.leaders.length === 0 ? 'admin' : action.leader.role
      return { ...state, leaders: [...state.leaders, { ...action.leader, role }] }
    }

    case 'updateLeader':
      return {
        ...state,
        leaders: state.leaders.map((l) => (l.id === action.id ? { ...l, ...action.patch } : l)),
      }

    case 'deleteLeader':
      return { ...state, leaders: state.leaders.filter((l) => l.id !== action.id) }

    case 'addGroup': {
      const name = action.name.trim()
      if (!name || state.settings.groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
        return state
      }
      return {
        ...state,
        settings: { ...state.settings, groups: [...state.settings.groups, { id: action.id, name, leaderId: '' }] },
      }
    }

    case 'removeGroup':
      return {
        ...state,
        // Anyone in the group loses the group, not their record.
        people: state.people.map((p) => (p.groupId === action.id ? { ...p, groupId: '' } : p)),
        settings: {
          ...state.settings,
          groups: state.settings.groups.filter((g) => g.id !== action.id),
        },
      }

    case 'addTag': {
      const name = action.name.trim()
      if (!name || state.settings.tags.some((t) => t.toLowerCase() === name.toLowerCase())) {
        return state
      }
      return { ...state, settings: { ...state.settings, tags: [...state.settings.tags, name] } }
    }

    case 'removeTag':
      return {
        ...state,
        people: state.people.map((p) => ({
          ...p,
          tags: p.tags.filter((t) => t !== action.name),
        })),
        settings: {
          ...state.settings,
          tags: state.settings.tags.filter((t) => t !== action.name),
        },
      }

    case 'importPeople': {
      // Existing names are skipped rather than merged, so an import can never
      // quietly overwrite a record someone has been editing.
      const seen = new Set(state.people.map((p) => nameKey(p.name)))
      const fresh = action.people.filter((p) => {
        const key = nameKey(p.name)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      return { ...state, people: [...state.people, ...fresh] }
    }

    case 'importAttendance': {
      // Names are matched to whoever is on the roster now, which includes anyone
      // added by the importPeople action dispatched just before this one.
      const byName = new Map(state.people.map((p) => [nameKey(p.name), p.id]))
      const sessions = state.sessions.map((s) => ({ ...s, present: [...s.present] }))
      const byDate = new Map(sessions.map((s) => [s.date, s]))

      for (const record of action.records) {
        const personId = byName.get(nameKey(record.name))
        if (!personId) continue

        let session = byDate.get(record.date)
        if (!session) {
          session = { id: newId(), date: record.date, label: '', note: '', present: [] }
          sessions.push(session)
          byDate.set(record.date, session)
        }

        // The same idempotency key as a live check-in, so importing a file twice
        // cannot double-count a night.
        const op = checkInOp(personId, record.date)
        if (session.present.some((a) => a.op === op)) continue
        // t stays 0 and src says why, so no report invents a 7pm arrival for it.
        session.present.push({ p: personId, t: 0, op, by: '', src: 'imported' })
      }

      return { ...state, sessions }
    }

    case 'setSessionNote':
      /**
       * A line about what happened that night, kept on the gathering rather
       * than on anybody in it. Written from the report, where the night is the
       * subject and a leader is already looking at who was there.
       */
      return {
        ...state,
        sessions: state.sessions.map((s) =>
          s.date === action.date ? { ...s, note: action.note } : s,
        ),
      }

    case 'setFirstSeen':
      return {
        ...state,
        people: state.people.map((p) =>
          p.id === action.id ? { ...p, firstSeen: action.firstSeen } : p,
        ),
      }

    case 'mergePeople': {
      const keep = state.people.find((p) => p.id === action.keepId)
      const merged = state.people.find((p) => p.id === action.mergeId)
      if (!keep || !merged || keep.id === merged.id) return state

      // The kept record wins on every field it has filled in; the other one fills
      // the blanks. Nothing a leader typed is thrown away silently.
      const fillBlank = (a: string, b: string): string => (a.trim() ? a : b)
      const combinedNotes = [keep.notes, merged.notes].map((n) => n.trim()).filter(Boolean)

      const combined: Person = {
        ...keep,
        preferred: fillBlank(keep.preferred, merged.preferred),
        phone: fillBlank(keep.phone, merged.phone),
        email: fillBlank(keep.email, merged.email),
        birthday: fillBlank(keep.birthday, merged.birthday),
        school: fillBlank(keep.school, merged.school),
        groupId: keep.groupId || merged.groupId,
        tags: [...new Set([...keep.tags, ...merged.tags])],
        notes: combinedNotes.join('\n\n'),
        // The earliest of the two: merging must never make someone look newer
        // than they are, which would put them back in the follow-up queue.
        firstSeen: keep.firstSeen < merged.firstSeen ? keep.firstSeen : merged.firstSeen,
        archived: keep.archived,
        followups: [...keep.followups, ...merged.followups].sort((a, b) => a.at - b.at),
      }

      const sessions = state.sessions.map((session) => {
        const hasMerged = session.present.some((a) => a.p === merged.id)
        if (!hasMerged) return session

        const keepOp = checkInOp(keep.id, session.date)
        const alreadyKept = session.present.some((a) => a.p === keep.id)

        return {
          ...session,
          present: session.present
            // A night both records attended collapses to one, not two.
            .filter((a) => !(a.p === merged.id && alreadyKept))
            .map((a) => (a.p === merged.id ? { ...a, p: keep.id, op: keepOp } : a)),
        }
      })

      return {
        ...state,
        people: state.people
          .filter((p) => p.id !== merged.id)
          .map((p) => (p.id === keep.id ? combined : p)),
        sessions,
        prayers: state.prayers.map((pr) =>
          pr.pid === merged.id ? { ...pr, pid: keep.id } : pr,
        ),
      }
    }

    case 'replaceAll':
      return action.state

    case 'mergeRemote':
      return applyRemote(state, action.incoming)
  }
}
