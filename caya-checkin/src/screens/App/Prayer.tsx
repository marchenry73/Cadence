import { useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { useAuth } from '../../store/AuthProvider'
import { newId } from '../../lib/id'
import { findByName } from '../../store/reducer'
import { Toast, useToast } from '../../components/Toast'
import { Secret } from '../../components/Secret'
import { useKeys } from '../../store/KeyProvider'
import type { Prayer } from '../../store/types'

type Filter = 'open' | 'all' | 'prayed'

export function PrayerTab({ onOpenProfile }: { onOpenProfile: (id: string) => void }) {
  const { state, dispatch, commitNow } = useStore()
  const { leaderId } = useAuth()
  const { toast, show, dismiss } = useToast()
  const { encrypt } = useKeys()
  const [filter, setFilter] = useState<Filter>('open')

  const prayers = [...state.prayers]
    .sort((a, b) => b.at - a.at)
    .filter((p) => (filter === 'all' ? true : filter === 'open' ? p.status === 'open' : p.status === 'prayed'))

  function leaderName(id: string): string {
    return state.leaders.find((l) => l.id === id)?.name ?? 'a leader'
  }

  async function add(): Promise<void> {
    const name = window.prompt('Whose request is this?')?.trim()
    if (!name) return
    const text = window.prompt('What would they like prayer for?')?.trim()
    if (!text) return
    const match = findByName(state.people, name)
    // Sealed before it reaches the store, exactly like one typed at the door.
    const sealed = await encrypt(text)
    commitNow()
    dispatch({
      type: 'addPrayer',
      id: newId(),
      pid: match?.id ?? '',
      name,
      text: sealed,
      at: Date.now(),
      by: leaderId ?? '',
    })
    show('Request added')
  }

  function remove(prayer: Prayer): void {
    const snapshot = prayer
    commitNow()
    dispatch({ type: 'deletePrayer', id: prayer.id })
    show('Request deleted', () => {
      commitNow()
      dispatch({
        type: 'addPrayer',
        id: snapshot.id,
        pid: snapshot.pid,
        name: snapshot.name,
        text: snapshot.text,
        at: snapshot.at,
        by: snapshot.by,
      })
    })
  }

  return (
    <>
      <div className="controls">
        <select
          aria-label="Filter requests"
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
        >
          <option value="open">Open</option>
          <option value="all">All</option>
          <option value="prayed">Prayed for</option>
        </select>
        <button type="button" className="btn btn-brand" onClick={() => void add()}>
          Add a request
        </button>
      </div>

      {prayers.length === 0 ? (
        <div className="empty">
          <h3>No requests here</h3>
          <p>
            Requests come in from the check-in screen when someone fills in the prayer box, and you
            can add one here if somebody tells you in person.
          </p>
        </div>
      ) : (
        prayers.map((prayer) => {
          const person = state.people.find((p) => p.id === prayer.pid)
          return (
            <div className="card" key={prayer.id}>
              <h3>{person?.name ?? prayer.name ?? 'Someone'}</h3>
              <p className="tile-sub">
                {new Date(prayer.at).toLocaleString()} ·{' '}
                {prayer.status === 'open' ? 'Open' : `Prayed for · by ${leaderName(prayer.by)}`}
              </p>
              <p style={{ color: 'var(--ink)' }}>
                <Secret value={prayer.text} />
              </p>

              {prayer.notes.length > 0 ? (
                <ul className="log-list" style={{ marginBottom: 'var(--space-3)' }}>
                  {prayer.notes.map((note, i) => (
                    <li key={`${note.at}-${i}`}>
                      <span className="log-when">
                        {new Date(note.at).toLocaleDateString()} · {leaderName(note.by)}
                      </span>
                      <div>
                        <Secret value={note.text} />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="card-actions">
                {prayer.status === 'open' ? (
                  <button
                    type="button"
                    className="btn btn-brand"
                    onClick={() => {
                      commitNow()
                      dispatch({
                        type: 'setPrayerStatus',
                        id: prayer.id,
                        status: 'prayed',
                        by: leaderId ?? '',
                      })
                    }}
                  >
                    Mark prayed for
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      dispatch({
                        type: 'setPrayerStatus',
                        id: prayer.id,
                        status: 'open',
                        by: leaderId ?? '',
                      })
                    }
                  >
                    Reopen
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const text = window.prompt('Add a note')?.trim()
                    if (!text) return
                    void encrypt(text).then((sealed) =>
                      dispatch({
                        type: 'addPrayerNote',
                        id: prayer.id,
                        at: Date.now(),
                        text: sealed,
                        by: leaderId ?? '',
                      }),
                    )
                  }}
                >
                  Add a note
                </button>
                {person ? (
                  <button type="button" className="btn" onClick={() => onOpenProfile(person.id)}>
                    Profile
                  </button>
                ) : null}
                <button type="button" className="btn btn-danger" onClick={() => remove(prayer)}>
                  Delete
                </button>
              </div>
            </div>
          )
        })
      )}

      <Toast toast={toast} onDismiss={dismiss} />
    </>
  )
}
