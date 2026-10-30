/**
 * When a backup was last taken off this tablet.
 *
 * There is no server and no automatic cloud copy, so the exported file is the
 * only thing standing between a dropped tablet and the loss of every record the
 * ministry has. Nobody remembers to export one unprompted, and the architecture
 * rules out a notification, so Setup shows the age instead.
 *
 * Deliberately a per-device note in localStorage rather than a field in the
 * database: it describes this tablet's habits, not the group's data, and
 * restoring a backup should not import someone else's idea of when they last
 * backed up.
 */

const KEY = 'caya.lastBackupAt'

export function noteBackupTaken(now: number = Date.now()): void {
  try {
    localStorage.setItem(KEY, String(now))
  } catch {
    // Storage disabled. The reminder simply keeps saying "never".
  }
}

/** Whole days since the last backup, or null if there has never been one. */
export function daysSinceBackup(now: number = Date.now()): number | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const at = Number(raw)
    if (!Number.isFinite(at) || at <= 0) return null
    return Math.floor((now - at) / 86_400_000)
  } catch {
    return null
  }
}

/** Past this, Setup nags. Three weeks is about six gatherings. */
export const STALE_AFTER_DAYS = 21

/** Exact time of the last backup, or null. Shown so a leader can judge for themselves. */
export function lastBackupAt(): number | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const at = Number(raw)
    return Number.isFinite(at) && at > 0 ? at : null
  } catch {
    return null
  }
}

const REMIND_KEY = 'caya.backupReminderDays'

/**
 * How long to go quiet before nagging. A per-device preference rather than a
 * setting in the database: it describes this tablet's habits, and restoring
 * someone else's backup should not import their idea of how often to nag.
 */
export const REMINDER_CHOICES = [
  { days: 7, label: 'a week' },
  { days: 14, label: 'two weeks' },
  { days: 21, label: 'three weeks' },
  { days: 30, label: 'a month' },
  { days: 90, label: 'three months' },
]

export function reminderDays(): number {
  try {
    const raw = localStorage.getItem(REMIND_KEY)
    const n = Number(raw)
    return REMINDER_CHOICES.some((c) => c.days === n) ? n : STALE_AFTER_DAYS
  } catch {
    return STALE_AFTER_DAYS
  }
}

export function setReminderDays(days: number): void {
  try {
    localStorage.setItem(REMIND_KEY, String(days))
  } catch {
    // Falls back to the default next time. Not worth telling anyone about.
  }
}
