import { db } from './schema'
import { todayISO } from '../lib/dates'
import type { StoreState } from '../store/types'

/**
 * A rolling automatic backup: one snapshot per day, the last seven kept.
 *
 * This is the answer to "I deleted someone by accident last Tuesday". It is not
 * protection against losing the device or clearing browser data, because it
 * lives in the same IndexedDB — Setup says so plainly, and points at the
 * downloadable backup for that.
 */

export const KEEP_DAYS = 7

export async function takeSnapshot(state: StoreState, date = todayISO()): Promise<void> {
  await db.snapshots.put({
    date,
    at: Date.now(),
    payload: JSON.stringify({
      people: state.people,
      sessions: state.sessions,
      prayers: state.prayers,
      leaders: state.leaders,
      settings: state.settings,
      schemaVersion: state.settings.schemaVersion,
    }),
  })

  const all = await db.snapshots.orderBy('date').toArray()
  const stale = all.slice(0, Math.max(0, all.length - KEEP_DAYS))
  if (stale.length > 0) {
    await db.snapshots.bulkDelete(stale.map((s) => s.date))
  }
}

export interface SnapshotSummary {
  date: string
  at: number
  people: number
  sessions: number
  bytes: number
}

export async function listSnapshots(): Promise<SnapshotSummary[]> {
  const all = await db.snapshots.orderBy('date').reverse().toArray()
  return all.map((row) => {
    let people = 0
    let sessions = 0
    try {
      const parsed = JSON.parse(row.payload) as { people?: unknown[]; sessions?: unknown[] }
      people = parsed.people?.length ?? 0
      sessions = parsed.sessions?.length ?? 0
    } catch {
      // A corrupt snapshot still gets listed, with zeroes, rather than hiding.
    }
    return { date: row.date, at: row.at, people, sessions, bytes: row.payload.length }
  })
}

export async function readSnapshot(date: string): Promise<string | null> {
  const row = await db.snapshots.get(date)
  return row?.payload ?? null
}
