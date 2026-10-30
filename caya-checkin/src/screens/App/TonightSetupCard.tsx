import { useMemo } from 'react'
import { useStore } from '../../store/StoreProvider'
import { LANGUAGE_LABELS, laneLabel } from '../../lib/smallGroups'
import { awayTonight, planCircles } from '../../lib/circles'
import { todayISO } from '../../lib/dates'
import type { Settings } from '../../store/types'

/**
 * The questions that have to be answered BEFORE anybody walks through the door.
 *
 * Shown first thing on the check-in screen on a meeting day, and at the top of
 * Setup. Two things change week to week and both are here: whether there are
 * small groups at all tonight, and which leaders are in the building.
 *
 * A group whose leader is away does not meet. Its people are spread evenly
 * across the groups that do, following the language rule, and they return to
 * their own group next week — nobody's standing group is touched.
 *
 * Every control here is the ONLY place its setting can be changed. Duplicating
 * a control is what produced "there are two ways to add a small group".
 */
export function TonightSetupCard({
  onToast,
  onDone,
  heading = 'Before tonight',
  intro,
}: {
  onToast: (m: string) => void
  /**
   * Given by the check-in screen, which shows this as a gate before the doors
   * open. Renders the button that finishes the night's setup. Setup itself
   * passes nothing, because there is nothing to finish there.
   */
  onDone?: () => void
  heading?: string
  intro?: string
}) {
  const { state, dispatch, commitNow } = useStore()
  const today = todayISO()
  const groups = state.settings.groups
  const announce = state.settings.announceGroups
  const away = useMemo(() => awayTonight(state.settings, today), [state.settings, today])

  const active = useMemo(() => state.people.filter((p) => !p.archived), [state.people])
  const byName = useMemo(
    () => [...active].sort((a, b) => a.name.localeCompare(b.name)),
    [active],
  )

  /**
   * What tonight produces, run against the whole roster so it can be seen and
   * argued with before anyone arrives.
   */
  const preview = useMemo(
    () => planCircles(active, groups, away, active, 'roster'),
    [active, groups, away],
  )

  function set(patch: Partial<Settings>): void {
    commitNow()
    dispatch({ type: 'setSettings', settings: patch })
  }

  function setLeader(groupId: string, leaderId: string): void {
    set({ groups: groups.map((g) => (g.id === groupId ? { ...g, leaderId } : g)) })
  }

  function setAway(groupId: string, isAway: boolean): void {
    const next = new Set(away)
    if (isAway) next.add(groupId)
    else next.delete(groupId)
    // Stamped with today, so it is forgotten by next week without anybody
    // having to remember to undo it.
    set({ awayTonight: { date: today, groupIds: [...next] } })
    const group = groups.find((g) => g.id === groupId)
    const leader = active.find((p) => p.id === group?.leaderId)
    onToast(
      isAway
        ? `${group?.name ?? 'That group'} is not meeting tonight — its people are spread across the others`
        : `${leader?.name ?? group?.name ?? 'That group'} is here tonight`,
    )
  }

  const meeting = groups.filter((g) => !away.has(g.id)).length

  return (
    <section className="section">
      <h2>{heading}</h2>

      <div className="card">
        <p className="tile-sub">
          {intro ??
            'Set these before anyone arrives. Who is in each group and what they speak is further down, and rarely changes.'}
        </p>

        {/* 1. Are we doing small groups at all? */}
        <div className="field" style={{ marginTop: 'var(--space-4)' }}>
          <label htmlFor="announce-groups">Are we having small groups tonight?</label>
          <select
            id="announce-groups"
            value={announce ? 'yes' : 'no'}
            onChange={(e) => {
              const on = e.target.value === 'yes'
              set({ announceGroups: on })
              onToast(on ? 'Small groups tonight' : 'No small groups tonight')
            }}
          >
            <option value="yes">Yes — tell people their group</option>
            <option value="no">No small groups tonight</option>
          </select>
          <p className="tile-sub">
            {announce
              ? 'After checking in, each person is shown the group to go to.'
              : 'Nobody is sent to a group. Use this on a guest-speaker or joint night — attendance is recorded exactly the same.'}
          </p>
        </div>

        {/* 2. Which leaders are here. This is what decides the shape of the night. */}
        {announce && groups.length > 0 ? (
          <>
            <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
              Who is leading tonight
            </p>
            <div className="table-wrap">
              <table>
                <tbody>
                  {groups.map((group) => {
                    const isAway = away.has(group.id)
                    return (
                      <tr key={group.id}>
                        <td>{group.name}</td>
                        <td>
                          <label className="visually-hidden" htmlFor={`lead-${group.id}`}>
                            Who leads {group.name}
                          </label>
                          <select
                            id={`lead-${group.id}`}
                            value={group.leaderId}
                            onChange={(e) => setLeader(group.id, e.target.value)}
                          >
                            <option value="">No leader set</option>
                            {byName.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} — {LANGUAGE_LABELS[p.language]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <label className="visually-hidden" htmlFor={`here-${group.id}`}>
                            Is {group.name} meeting tonight
                          </label>
                          <select
                            id={`here-${group.id}`}
                            value={isAway ? 'away' : 'here'}
                            onChange={(e) => setAway(group.id, e.target.value === 'away')}
                          >
                            <option value="here">Here</option>
                            <option value="away">Away tonight</option>
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="tile-sub">
              {away.size === 0
                ? `All ${groups.length} groups meet.`
                : `${meeting} of ${groups.length} groups meet. A group whose leader is away is spread evenly across the others, keeping everyone who speaks only Creole beside somebody who can translate. They go back to their own group next week.`}
            </p>

            {/* What that produces. */}
            {preview.circles.length > 0 ? (
              <>
                <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
                  If everyone came, that would be
                </p>
                <ul className="log-list">
                  {preview.circles.map((c) => (
                    <li key={c.id}>
                      {c.name}
                      <span className="log-when">
                        {' '}
                        {c.members.length} {c.members.length === 1 ? 'person' : 'people'} ·{' '}
                        {laneLabel(c.lane)}
                        {c.leaders.length > 0
                          ? ` · led by ${c.leaders.map((l) => l.name).join(' and ')}`
                          : ' · no leader set'}
                      </span>
                    </li>
                  ))}
                </ul>
                {[...preview.notes, ...preview.problems].map((n) => (
                  <p className="tile-sub" key={n}>
                    {n}
                  </p>
                ))}
              </>
            ) : null}
          </>
        ) : null}

        {announce && groups.length === 0 ? (
          <p className="warn-banner" style={{ marginTop: 'var(--space-3)' }}>
            There are no small groups yet, so nobody can be told one. A leader can add them in
            Setup, under Small groups.
          </p>
        ) : null}

        {/*
          Only the check-in screen passes this. Everything above saved itself as
          it changed, so this opens the doors rather than committing anything —
          nothing is lost if the tablet is put down instead.
        */}
        {onDone ? (
          <>
            <div className="card-actions" style={{ marginTop: 'var(--space-4)' }}>
              <button type="button" className="btn btn-brand" onClick={onDone}>
                Open check-in
              </button>
            </div>
            <p className="tile-sub">
              Asked once, between 6am and 8pm on a meeting day. After you open check-in it goes
              away for the night, and any change is made in Setup.
            </p>
          </>
        ) : null}
      </div>
    </section>
  )
}
