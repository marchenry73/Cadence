import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { newId } from '../../lib/id'
import { titleCaseName } from '../../lib/names'
import { nameKey } from '../../store/reducer'
import { todayISO } from '../../lib/dates'
import type { Person } from '../../store/types'

/**
 * Adding a batch of people by name alone.
 *
 * The CSV importer covers a file from another system. This covers the far more
 * common case: a leader with a list of names in their head or in a message, who
 * wants them on the roster before Wednesday.
 *
 * The "been here before" switch matters more than it looks. Someone added today
 * with today's firstSeen counts as a first-timer, shows an orange "new" pill,
 * and lands at the top of the follow-up queue as somebody to welcome. For twenty
 * existing regulars that is twenty pieces of wrong work.
 */
export function BulkAddCard({
  onToast,
  onCommit,
}: {
  onToast: (message: string, undo?: () => void) => void
  onCommit: () => void
}) {
  const { state, dispatch } = useStore()
  const [text, setText] = useState('')
  const [beenBefore, setBeenBefore] = useState(true)
  const [since, setSince] = useState('')

  const parsed = useMemo(() => {
    const onRoster = new Set(state.people.map((p) => nameKey(p.name)))
    const seenHere = new Set<string>()
    const fresh: string[] = []
    const duplicates: string[] = []

    for (const line of text.split(/[\n,]/)) {
      const name = titleCaseName(line)
      if (!name) continue
      const key = nameKey(name)
      if (onRoster.has(key) || seenHere.has(key)) {
        duplicates.push(name)
        continue
      }
      seenHere.add(key)
      fresh.push(name)
    }
    return { fresh, duplicates }
  }, [text, state.people])

  function add(): void {
    if (parsed.fresh.length === 0) return

    // A person added as "been here before" needs a firstSeen in the past, or the
    // app will treat them as brand new. Their earliest known gathering is the
    // most honest choice; failing that, the group's first recorded night.
    const earliestSession = [...state.sessions].sort((a, b) => a.date.localeCompare(b.date))[0]
    const backdate = since || earliestSession?.date || '2020-01-01'
    const firstSeen = beenBefore ? backdate : todayISO()

    const people: Person[] = parsed.fresh.map((name) => ({
      id: newId(),
      name,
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
      firstSeen,
      archived: false,
      followups: [],
      snoozedUntil: '',
    }))

    onCommit()
    dispatch({ type: 'importPeople', people })
    const ids = new Set(people.map((p) => p.id))
    onToast(`${people.length} people added`, () => {
      onCommit()
      for (const id of ids) dispatch({ type: 'deletePerson', id })
    })
    setText('')
  }

  return (
    <section className="section">
      <h2>Add a list of people</h2>
      <div className="card">
        <p>
          One name per line, or separated by commas. Names are capitalised for you and anyone
          already on the roster is skipped.
        </p>

        <div className="field">
          <label htmlFor="bulk-names">Names</label>
          <textarea
            id="bulk-names"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'marc henry\nada lovelace\ngrace hopper'}
            rows={6}
          />
        </div>

        <label className="check-row">
          <input
            type="checkbox"
            checked={beenBefore}
            onChange={(e) => setBeenBefore(e.target.checked)}
          />
          <span>These people have been before — do not treat them as first-timers</span>
        </label>

        {beenBefore ? (
          <div className="field">
            <label htmlFor="bulk-since">Roughly since when? (optional)</label>
            <input
              id="bulk-since"
              type="date"
              value={since}
              onChange={(e) => setSince(e.target.value)}
            />
            <p className="tile-sub">
              Left blank, they are dated to your earliest recorded gathering. This only affects
              whether they look new; it does not invent attendance for them.
            </p>
          </div>
        ) : null}

        {parsed.fresh.length > 0 || parsed.duplicates.length > 0 ? (
          <p className="message-preview">
            {parsed.fresh.length} to add
            {parsed.duplicates.length > 0
              ? ` · ${parsed.duplicates.length} already on the roster: ${parsed.duplicates.slice(0, 5).join(', ')}${parsed.duplicates.length > 5 ? '…' : ''}`
              : ''}
          </p>
        ) : null}

        <div className="card-actions">
          <button
            type="button"
            className="btn btn-brand"
            disabled={parsed.fresh.length === 0}
            onClick={add}
          >
            Add {parsed.fresh.length} people
          </button>
        </div>
      </div>
    </section>
  )
}
