import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { db } from '../db/schema'

interface State {
  error: Error | null
}

/**
 * A crash must never trap the data. Whatever went wrong, this screen can still
 * read IndexedDB directly and hand over a backup file, so an evening's
 * check-ins are recoverable even if the app itself is broken.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Nothing is reported anywhere: there is no server and no telemetry.
    // eslint-disable-next-line no-console
    console.error('CAYA Check-In crashed', error, info.componentStack)
  }

  private async downloadBackup(): Promise<void> {
    const [people, sessions, prayers, leaders, meta] = await Promise.all([
      db.people.toArray(),
      db.sessions.toArray(),
      db.prayers.toArray(),
      db.leaders.toArray(),
      db.meta.toArray(),
    ])
    const settingsRow = meta.find((m) => m.key === 'settings')
    const keysRow = meta.find((m) => m.key === 'keys')
    const payload = JSON.stringify(
      {
        app: 'caya-checkin',
        exportedAt: new Date().toISOString(),
        schemaVersion: 1,
        people,
        sessions,
        prayers,
        leaders,
        settings: settingsRow?.value ?? {},
        keys: keysRow?.value ?? null,
      },
      null,
      2,
    )
    const blob = new Blob([payload], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `caya-rescue-backup-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children

    return (
      <main className="app-main">
        <div className="placeholder">
          <h1>Something went wrong</h1>
          <p>
            The app hit a problem and stopped. Your data is still on this device and has not been
            touched. Download a backup before doing anything else, then reload the page.
          </p>
          <div className="card-actions" style={{ marginTop: 'var(--space-4)' }}>
            <button
              type="button"
              className="btn btn-brand"
              onClick={() => void this.downloadBackup()}
            >
              Download a backup
            </button>
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              Reload the app
            </button>
          </div>
        </div>
      </main>
    )
  }
}
