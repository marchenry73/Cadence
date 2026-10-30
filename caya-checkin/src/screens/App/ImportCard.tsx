import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { TARGET_LABELS, guessMapping, looksLikeHeader, parseCsv } from '../../lib/csv'
import type { Target } from '../../lib/csv'
import { buildImport } from '../../lib/importPeople'
import { todayISO } from '../../lib/dates'

/**
 * Import is a three step card: paste or choose a file, correct the column
 * guesses, then confirm. Nothing is written until the last step, so a wrong
 * guess is always recoverable by changing a dropdown.
 */
export function ImportCard({
  onToast,
  onCommit,
}: {
  onToast: (message: string, undo?: () => void) => void
  onCommit: () => void
}) {
  const { state, dispatch } = useStore()
  const [text, setText] = useState('')
  const [mapping, setMapping] = useState<Target[]>([])
  const [hasHeader, setHasHeader] = useState(true)

  const rows = useMemo(() => (text.trim() ? parseCsv(text) : []), [text])
  const dataRows = hasHeader ? rows.slice(1) : rows

  // Without a header row the columns are called "Column 1", "Column 2" and so on,
  // so a leader can still say what each one holds.
  const headers = useMemo(() => {
    const first = rows[0] ?? []
    if (hasHeader) return first
    return Array.from({ length: first.length }, (_, i) => `Column ${i + 1}`)
  }, [hasHeader, rows])

  function load(raw: string): void {
    setText(raw)
    const parsed = parseCsv(raw)
    const header = looksLikeHeader(parsed)
    setHasHeader(header)
    const firstRow = parsed[0] ?? []
    setMapping(
      header
        ? guessMapping(firstRow)
        : Array.from({ length: firstRow.length }, () => 'skip' as Target),
    )
  }

  const plan = useMemo(
    () =>
      dataRows.length > 0
        ? buildImport(
            dataRows,
            mapping,
            state.people,
            state.settings.groups,
            state.settings.tags,
            todayISO(),
          )
        : null,
    [dataRows, mapping, state.people, state.settings.groups, state.settings.tags],
  )

  function runImport(): void {
    if (!plan || plan.people.length === 0) return
    onCommit()
    for (const group of plan.newGroups) {
      dispatch({ type: 'addGroup', id: group.id, name: group.name })
    }
    for (const tag of plan.newTags) {
      dispatch({ type: 'addTag', name: tag })
    }
    const added = plan.people
    dispatch({ type: 'importPeople', people: added })

    // Attendance is applied after the people, so names can be matched to the
    // rows just created. Idempotency keys mean importing the same file twice
    // cannot double-count a night.
    if (plan.attendance.length > 0) {
      dispatch({ type: 'importAttendance', records: plan.attendance })
    }
    const ids = new Set(added.map((p) => p.id))
    onToast(`${added.length} people added`, () => {
      onCommit()
      for (const id of ids) dispatch({ type: 'deletePerson', id })
    })
    setText('')
    setMapping([])
  }

  return (
    <section className="section">
      <h2>Import people</h2>
      <div className="card">
        <p>
          A list from Elvanto, Planning Center, Breeze, Jotform or any spreadsheet. The file is
          read here on the device and never uploaded.
        </p>

        <div className="card-actions">
          <input
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            aria-label="Choose a CSV file"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) return
              void file.text().then(load)
            }}
          />
        </div>

        <div className="field">
          <label htmlFor="paste">Or paste it here</label>
          <textarea
            id="paste"
            value={text}
            onChange={(e) => load(e.target.value)}
            placeholder="First Name,Last Name,Email,Mobile"
          />
        </div>

        {rows.length > 0 ? (
          <>
            <label className="check-row">
              <input
                type="checkbox"
                checked={hasHeader}
                onChange={(e) => {
                  setHasHeader(e.target.checked)
                  const firstRow = rows[0] ?? []
                  setMapping(
                    e.target.checked
                      ? guessMapping(firstRow)
                      : Array.from({ length: firstRow.length }, () => 'skip' as Target),
                  )
                }}
              />
              <span>The first row is column headings</span>
            </label>

            <p className="section-label">What is in each column?</p>
            {headers.map((header, i) => (
              <div className="field" key={i}>
                <label htmlFor={'map-' + i}>{header || `Column ${i + 1}`}</label>
                <select
                  id={'map-' + i}
                  value={mapping[i] ?? 'skip'}
                  onChange={(e) => {
                    const next = [...mapping]
                    next[i] = e.target.value as Target
                    setMapping(next)
                  }}
                >
                  {TARGET_LABELS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}

            {plan ? (
              <>
                <p className="section-label">First few rows as they will be saved</p>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Name</th>
                        <th scope="col">Phone</th>
                        <th scope="col">Email</th>
                        <th scope="col">Birthday</th>
                        <th scope="col">Group</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.people.slice(0, 4).map((p) => (
                        <tr key={p.id}>
                          <td>{p.name}</td>
                          <td>{p.phone || '—'}</td>
                          <td>{p.email || '—'}</td>
                          <td className="num">{p.birthday || '—'}</td>
                          <td>
                            {plan.newGroups.find((g) => g.id === p.groupId)?.name ??
                              state.settings.groups.find((g) => g.id === p.groupId)?.name ??
                              '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="tile-sub" style={{ marginTop: 'var(--space-3)' }}>
                  {plan.added} will be added · {plan.skipped} repeated or already on the roster
                  {plan.newGroups.length > 0
                    ? ` · ${plan.newGroups.length} new small group(s)`
                    : ''}
                  {plan.newTags.length > 0 ? ` · ${plan.newTags.length} new tag(s)` : ''}
                </p>

                {plan.dates.length > 0 ? (
                  <p className="message-preview">
                    This file also carries past attendance: {plan.attendance.length} check-ins
                    across {plan.dates.length} gatherings, from {plan.dates[0]} to{' '}
                    {plan.dates[plan.dates.length - 1]}. Importing brings that history in, so
                    reports and the follow-up queue work from day one.
                  </p>
                ) : null}

                <div className="card-actions">
                  <button
                    type="button"
                    className="btn btn-brand"
                    disabled={plan.added === 0}
                    onClick={runImport}
                  >
                    Import {plan.added} people
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    onClick={() => {
                      setText('')
                      setMapping([])
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  )
}
