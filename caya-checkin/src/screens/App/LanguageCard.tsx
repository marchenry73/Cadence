import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { attendedCount, lastSeen } from '../../store/derive'
import { Collapsible } from '../../components/Collapsible'
import type { Language, Person } from '../../store/types'

/**
 * Setting everyone's language, in one pass.
 *
 * Doing this one profile at a time means opening, scrolling, choosing and
 * closing a panel 197 times, which is not a thing anybody finishes. Here every
 * person is a row with four buttons, and the whole roster is a few minutes of
 * tapping.
 *
 * Ordered by how often somebody actually attends, and filtered to the people
 * still unrecorded by default — so the fifteen minutes spent here are spent on
 * the people who will be in a room on Wednesday, not on a directory contact who
 * has never come.
 */

const OPTIONS: Array<{ value: Language; short: string; title: string }> = [
  { value: 'both', short: 'Both', title: 'Speaks Creole and English' },
  { value: 'creole', short: 'Creole', title: 'Speaks only Creole' },
  { value: 'english', short: 'English', title: 'Speaks only English' },
  { value: '', short: 'Clear', title: 'Not recorded' },
]

type Filter = 'todo' | 'attended' | 'all' | 'done'

export function LanguageCard({ onToast }: { onToast: (m: string, undo?: () => void) => void }) {
  const { state, dispatch, commitNow } = useStore()
  const [filter, setFilter] = useState<Filter>('todo')
  const [query, setQuery] = useState('')

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return state.people
      .filter((p) => !p.archived)
      .map((p) => ({ person: p, visits: attendedCount(state.sessions, p.id) }))
      .filter(({ person, visits }) => {
        if (q && !person.name.toLowerCase().includes(q)) return false
        if (filter === 'todo') return person.language === ''
        if (filter === 'done') return person.language !== ''
        if (filter === 'attended') return visits > 0
        return true
      })
      .sort((a, b) => b.visits - a.visits || a.person.name.localeCompare(b.person.name))
  }, [state.people, state.sessions, filter, query])

  const active = state.people.filter((p) => !p.archived)
  const recorded = active.filter((p) => p.language !== '').length

  function set(person: Person, language: Language): void {
    if (person.language === language) return
    commitNow()
    dispatch({ type: 'updatePerson', id: person.id, patch: { language } })
  }

  /**
   * The bulk shortcut, and the only one offered.
   *
   * There is deliberately no "mark everyone Creole" or "mark everyone English":
   * either would put somebody in a group they cannot follow while looking like
   * it had been checked. Marking people bilingual is the one bulk action that
   * cannot strand anybody, because a bilingual person can sit anywhere — and it
   * is still offered only for the people showing in the list right now.
   */
  function markListedBilingual(): void {
    const todo = rows.filter((r) => r.person.language !== 'both')
    if (todo.length === 0) {
      onToast('Everybody in this list is already marked as speaking both')
      return
    }
    if (
      !window.confirm(
        `Mark ${todo.length} ${todo.length === 1 ? 'person' : 'people'} as speaking Creole and English?\n\n` +
          `Only do this for people you know speak both. Anyone marked this way can be put in any small group, ` +
          `including one held entirely in Creole.`,
      )
    ) {
      return
    }
    const before = state
    commitNow()
    for (const { person } of todo) {
      dispatch({ type: 'updatePerson', id: person.id, patch: { language: 'both' } })
    }
    onToast(`${todo.length} marked as speaking both`, () => {
      commitNow()
      dispatch({ type: 'replaceAll', state: before })
    })
  }

  return (
    <Collapsible title="Who speaks what" summary={`${recorded} of ${active.length} recorded`}>

      <div className="card">
        <p className="tile-sub">
          {recorded} of {active.length} recorded. Tap a button on each row. Nobody is guessed at —
          until someone is set here, nobody knows whether they need a translator beside them.
        </p>

        <div className="controls" style={{ marginTop: 'var(--space-3)' }}>
          <input
            type="search"
            aria-label="Find a person"
            placeholder="Find a name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="Show"
            value={filter}
            onChange={(e) => setFilter(e.target.value as Filter)}
          >
            <option value="todo">Still to do</option>
            <option value="attended">Everyone who has attended</option>
            <option value="all">Everyone on the roster</option>
            <option value="done">Already recorded</option>
          </select>
        </div>

        {rows.length === 0 ? (
          <p className="card">
            {filter === 'todo'
              ? 'Everybody has a language recorded.'
              : 'Nobody matches that.'}
          </p>
        ) : (
          <>
            <ul className="lang-list">
              {rows.map(({ person, visits }) => (
                <li key={person.id} className="lang-row">
                  <span className="lang-who">
                    <span className="lang-name">{person.name}</span>
                    <span className="lang-meta">
                      {visits === 0
                        ? 'never attended'
                        : `${visits} ${visits === 1 ? 'visit' : 'visits'} · last ${lastSeen(state.sessions, person.id)}`}
                    </span>
                  </span>
                  <span className="lang-buttons">
                    {OPTIONS.map((o) => (
                      <button
                        key={o.value || 'clear'}
                        type="button"
                        className={'lang-btn' + (person.language === o.value ? ' on' : '')}
                        aria-pressed={person.language === o.value}
                        title={o.title}
                        onClick={() => set(person, o.value)}
                      >
                        {o.short}
                      </button>
                    ))}
                  </span>
                </li>
              ))}
            </ul>

            <div className="card-actions" style={{ marginTop: 'var(--space-3)' }}>
              <button type="button" className="btn" onClick={markListedBilingual}>
                Mark these {rows.length} as speaking both
              </button>
            </div>
            <p className="tile-sub">
              Only for people you know speak both. There is no bulk button for Creole or English
              alone, because getting one of those wrong puts somebody in a room they cannot follow.
            </p>
          </>
        )}
      </div>
    </Collapsible>
  )
}
