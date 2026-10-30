import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { presentIds } from '../CheckIn/matching'
import { todayISO } from '../../lib/dates'
import { isMeetingDay } from '../../lib/meeting'
import { LANGUAGE_LABELS, canJoin, laneLabel } from '../../lib/smallGroups'
import { awayTonight, planCircles } from '../../lib/circles'
import type { Person } from '../../store/types'

/**
 * Try a check-in without one happening.
 *
 * "Does it put people in the right group" is not a question anybody should have
 * to answer by checking a real person in on a real Wednesday and then undoing
 * it — undoing a check-in is exactly the operation that used to leave phantom
 * gatherings behind. This runs the same code the door screen runs and shows
 * what the person would be told, while writing precisely nothing.
 *
 * It also shows the reasoning, because "Group B" on its own is not something a
 * leader can check. Which groups this person may join, which they may not, and
 * why, is what makes the answer verifiable.
 */
export function TryItCard() {
  const { state } = useStore()
  const [personId, setPersonId] = useState('')
  const today = todayISO()

  const groups = state.settings.groups
  const active = useMemo(
    () => [...state.people].filter((p) => !p.archived).sort((a, b) => a.name.localeCompare(b.name)),
    [state.people],
  )

  const person = active.find((p) => p.id === personId)

  const here = useMemo(() => presentIds(state.sessions, today), [state.sessions, today])

  /**
   * What tonight would look like if this person walked in now: everyone already
   * checked in, plus them. Run through the same balancer the leader screen uses.
   */
  const preview = useMemo(() => {
    if (!person) return null
    const present = active.filter((p) => here.has(p.id) || p.id === person.id)
    return planCircles(present, groups, awayTonight(state.settings, today), active)
  }, [person, active, here, groups, state.settings, today])

  const homeGroup = groups.find((g) => g.id === person?.groupId)
  const tonightGroup = preview?.circles.find((c) => c.members.some((m) => m.id === person?.id))

  /**
   * Which groups this person could join, asked of the SAME rule every other
   * screen uses. This used to be a private copy of the rule, so when the rule
   * changed, this preview would have gone on enforcing the old one while
   * claiming to show what the door screen does.
   */
  const allowed = person
    ? groups.map((g) => {
        const members = active.filter((p) => p.groupId === g.id && p.id !== person.id)
        const leader = active.find((p) => p.id === g.leaderId) ?? null
        const ok = canJoin(person, members, leader)
        return {
          group: g,
          ok,
          why: ok ? '' : 'nobody in it speaks both languages to translate for them',
        }
      })
    : []

  const openToday = isMeetingDay(today, state.settings)

  return (
    <section className="section">
      <h2>Try a check-in</h2>
      <div className="card">
        <p className="tile-sub">
          See exactly what somebody would be shown at the door, and why. Nothing is saved — no
          check-in is recorded and no attendance changes.
        </p>

        <div className="field" style={{ marginTop: 'var(--space-3)' }}>
          <label htmlFor="try-person">Pretend this person checks in</label>
          <select id="try-person" value={personId} onChange={(e) => setPersonId(e.target.value)}>
            <option value="">Pick someone…</option>
            {active.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {LANGUAGE_LABELS[p.language]}
              </option>
            ))}
          </select>
        </div>

        {!openToday ? (
          <div className="warn-banner">
            Today is not a meeting day, so the real door screen is closed. This preview still shows
            what would happen on a Wednesday.
          </div>
        ) : null}

        {person ? (
          <>
            {/* What the person themselves would see. */}
            <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
              What {person.name.split(' ')[0]} would see
            </p>
            <div className="try-screen">
              <div className="try-tick" aria-hidden="true">
                ✓
              </div>
              <div className="try-name">You&rsquo;re in, {person.name.split(' ')[0]}</div>
              {homeGroup ? (
                <div className="try-group">
                  <span className="try-group-label">Your small group</span>
                  <span className="try-group-name">{homeGroup.name}</span>
                </div>
              ) : (
                <div className="try-none">No small group yet — nothing would be shown</div>
              )}
            </div>

            <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
              Why
            </p>
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr>
                    <td>They speak</td>
                    <td>{LANGUAGE_LABELS[person.language]}</td>
                  </tr>
                  <tr>
                    <td>Their usual group</td>
                    <td>{homeGroup?.name ?? 'none set'}</td>
                  </tr>
                  <tr>
                    <td>Tonight they would sit with</td>
                    <td>
                      {tonightGroup
                        ? `${tonightGroup.name} · ${tonightGroup.members.length} people · ${laneLabel(tonightGroup.lane)}`
                        : 'no group — there are none set up'}
                    </td>
                  </tr>
                  {tonightGroup && !tonightGroup.from.some((g) => g.id === person.groupId) ? (
                    <tr>
                      <td>Moved tonight because</td>
                      <td>their own group is not meeting, or the groups were uneven — they are visiting</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            {groups.length > 0 ? (
              <>
                <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
                  Which groups they may join
                </p>
                <div className="table-wrap">
                  <table>
                    <tbody>
                      {allowed.map(({ group, ok, why }) => (
                        <tr key={group.id}>
                          <td>{group.name}</td>
                          <td>{ok ? 'Allowed' : `No — ${why}`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}

            {preview && preview.circles.length > 0 ? (
              <>
                <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
                  How tonight would be split, with them
                </p>
                <div className="table-wrap">
                  <table>
                    <tbody>
                      {preview.circles.map((c) => (
                        <tr key={c.id}>
                          <td>{c.name}</td>
                          <td className="num">{c.members.length}</td>
                          <td>{laneLabel(c.lane)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {preview.problems.map((p) => (
                  <p className="warn-banner" key={p}>
                    {p}
                  </p>
                ))}
              </>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  )
}

/** Unused export kept out; the card is self-contained. */
export type TryItPerson = Person
