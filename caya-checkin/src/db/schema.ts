import Dexie from 'dexie'
import type { EntityTable } from 'dexie'
import type { Leader, Person, Prayer, Session } from '../store/types'

/** A single row holding the settings object, plus the schema version. */
export interface MetaRow {
  key: 'settings' | 'schemaVersion' | 'lastSaved' | 'keys' | 'syncMemory'
  value: unknown
}

/** One rolling backup snapshot. At most seven are kept. */
export interface SnapshotRow {
  /** The ISODate the snapshot was taken. One per day. */
  date: string
  at: number
  payload: string
}

export class CayaDatabase extends Dexie {
  people!: EntityTable<Person, 'id'>
  sessions!: EntityTable<Session, 'id'>
  prayers!: EntityTable<Prayer, 'id'>
  leaders!: EntityTable<Leader, 'id'>
  meta!: EntityTable<MetaRow, 'key'>
  snapshots!: EntityTable<SnapshotRow, 'date'>

  constructor(name = 'caya-checkin') {
    super(name)
    this.version(1).stores({
      people: 'id, name, archived, firstSeen, groupId',
      sessions: 'id, &date',
      prayers: 'id, pid, status, at',
      leaders: 'id, name, active',
      meta: 'key',
      snapshots: 'date, at',
    })
  }
}

export const db = new CayaDatabase()
