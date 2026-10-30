import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { presentIds } from '../CheckIn/matching'
import { todayISO } from '../../lib/dates'
import { LANGUAGE_LABELS, assignGroups, laneLabel, laneOf, languageProblems } from '../../lib/smallGroups'
import { awayTonight, planCircles } from '../../lib/circles'
import { Collapsible } from '../../components/Collapsible'
import type { Person } from '../../store/types'

/**
 * Small groups: who leads each one, who belongs to it, and who is in it tonight.
 *
 * Two different arrangements live here and they are deliberately not the same
 * thing. The standing group is a person's own, the same every week, and it is
 * what the check-in screen tells them when they arrive. Tonight's split is
 * whoever actually turned up, evened out — because a different set of people
 * comes each Wednesday and the standing groups alone produce a table of nine
 * beside a table of two.
 *
 * Every arrangement here obeys one rule: anybody who speaks only Creole is
 * seated beside somebody who speaks both, so they have a translator.
 */
export function SmallGroupsCard({ onToast }: { onToast: (m: string, undo?: () => void) => void }) {
  const { state, dispatch, commitNow } = useStore()
  const [newName, setNewName] = useState('')
  const [showGroupId, setShowGroupId] = useState('')
  const today = todayISO()

  const groups = state.settings.groups
  const active = useMemo(() => state.people.filter((p) => !p.archived), [state.people])

  const here = useMemo(() => presentIds(state.sessions, today), [state.sessions, today])
  const present = useMemo(() => active.filter((p) => here.has(p.id)), [active, here])

  const away = useMemo(() => awayTonight(state.settings, today), [state.settings, today])
  const problems = useMemo(() => languageProblems(active, groups), [active, groups])

  /**
   * Tonight's circles, from whoever has actually checked in.
   *
   * The whole roster is passed as well so a circle can still name the leader of
   * a group whose leader is away — a stand-in needs to know whose circle they
   * are covering.
   */
  const tonight = useMemo(
    () => planCircles(present, groups, away, active),
    [present, groups, away, active],
  )

  /**
   * Removing a group deletes the group, never a person.
   *
   * Its members simply end up with no small group, which the "Give everyone a
   * group" button above will fix. Saying how many people that affects matters:
   * a leader who removes "Group C" without realising twenty-seven people are in
   * it has just undone a term's worth of arranging, and the undo on the toast is
   * the only way back.
   */
  function removeGroup(id: string, name: string, memberCount: number): void {
    if (
      memberCount > 0 &&
      !window.confirm(
        `Remove ${name}?\n\n${memberCount} ${memberCount === 1 ? 'person' : 'people'} will be left with no small group. ` +
          `Nobody is deleted and no attendance is lost.`,
      )
    ) {
      return
    }
    const before = state
    commitNow()
    dispatch({ type: 'removeGroup', id })
    onToast(`${name} removed. Nobody was deleted.`, () => {
      commitNow()
      dispatch({ type: 'replaceAll', state: before })
    })
  }

  const byLanguage = useMemo(() => {
    const counts = { '': 0, creole: 0, english: 0, both: 0 }
    for (const p of active) counts[p.language]++
    return counts
  }, [active])


  function addGroup(): void {
    const name = newName.trim()
    if (!name) return
    if (groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
      onToast(`There is already a group called ${name}`)
      return
    }
    dispatch({ type: 'addGroup', id: crypto.randomUUID(), name })
    setNewName('')
    onToast(`${name} added`)
  }

  /**
   * How many people are usually in the room, from the last eight gatherings.
   *
   * The roster is 197 and a Wednesday is closer to 30, so sizing groups off the
   * roster would produce twenty groups of two. What matters is who turns up.
   */
  const typical = useMemo(() => {
    const recent = [...state.sessions]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-8)
      .map((s) => s.present.length)
    if (recent.length === 0) return 0
    return Math.round(recent.reduce((a, b) => a + b, 0) / recent.length)
  }, [state.sessions])

  // Six or seven to a group: small enough that everybody speaks, large enough
  // to survive half of them not coming.
  const suggested = typical === 0 ? 0 : Math.max(1, Math.round(typical / 6))

  function createSuggested(): void {
    const missing = suggested - groups.length
    if (missing <= 0) return
    const before = state
    commitNow()
    for (let i = 0; i < missing; i++) {
      const name = `Group ${String.fromCharCode(65 + groups.length + i)}`
      dispatch({ type: 'addGroup', id: crypto.randomUUID(), name })
    }
    onToast(`${missing} ${missing === 1 ? 'group' : 'groups'} added. Rename them to suit.`, () => {
      commitNow()
      dispatch({ type: 'replaceAll', state: before })
    })
  }

  /**
   * Fill the gaps without disturbing anybody who is already settled.
   *
   * Three kinds of person move and no others: somebody with no group, a
   * Creole-only speaker with nobody to translate, and — only when one group has ended
   * up holding every bilingual speaker — enough of those to leave the other
   * groups able to take a Creole-only member. That last kind is the only one
   * who was fine where they were, so anyone in it is named before the move
   * rather than after.
   */
  function autoAssign(): void {
    const { changes, problems: found } = assignGroups(active, groups)
    if (changes.size === 0) {
      onToast(found[0] ?? 'Everybody already has a group they can follow')
      return
    }

    const settled = active.filter(
      (p) => changes.has(p.id) && p.groupId && groups.some((g) => g.id === p.groupId),
    )
    if (settled.length > 0) {
      const names = settled.map((p) => p.name).join(', ')
      if (
        !window.confirm(
          `${settled.length} ${settled.length === 1 ? 'person is' : 'people are'} already in a group that works for ${settled.length === 1 ? 'them' : 'them'}, and moving ${settled.length === 1 ? 'them' : 'them'} is what lets the other groups take somebody who speaks only Creole:\n\n${names}\n\nMove ${settled.length === 1 ? 'this person' : 'these people'}?`,
        )
      ) {
        return
      }
    }

    const before = state
    commitNow()
    for (const [personId, groupId] of changes) {
      dispatch({ type: 'updatePerson', id: personId, patch: { groupId } })
    }
    onToast(
      `${changes.size} ${changes.size === 1 ? 'person' : 'people'} placed. Nobody else moved.`,
      () => {
        commitNow()
        dispatch({ type: 'replaceAll', state: before })
      },
    )
  }

  return (
    <Collapsible
      title="Small groups"
      summary={
        groups.length === 0
          ? 'none yet'
          : `${groups.length} ${groups.length === 1 ? 'group' : 'groups'}` +
            (away.size > 0 ? ` · ${away.size} not meeting tonight` : '')
      }
    >
      <div className="card">
        <p className="tile-sub">
          Everybody keeps the same group every week, and sees it when they check in. Groups are
          held in English, and anyone who speaks only Creole is always seated beside somebody who
          can translate.
        </p>

        <p className="section-label" style={{ marginTop: 'var(--space-3)' }}>
          Who speaks what
        </p>
        <div className="table-wrap">
          <table>
            <tbody>
              <tr>
                <td>{LANGUAGE_LABELS['both']}</td>
                <td className="num">{byLanguage.both}</td>
              </tr>
              <tr>
                <td>{LANGUAGE_LABELS['creole']}</td>
                <td className="num">{byLanguage.creole}</td>
              </tr>
              <tr>
                <td>{LANGUAGE_LABELS['english']}</td>
                <td className="num">{byLanguage.english}</td>
              </tr>
              <tr>
                <td>{LANGUAGE_LABELS['']}</td>
                <td className="num">{byLanguage['']}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {byLanguage[''] > 0 ? (
          <p className="tile-sub">
            Set a language on each person&rsquo;s profile. Until it is set, nobody knows whether
            they need a translator — and a Creole-only speaker nobody recorded is exactly who gets
            left without one.
          </p>
        ) : null}

        {problems.length > 0 ? (
          <>
            <p className="section-label" style={{ marginTop: 'var(--space-4)' }}>
              Needs a decision
            </p>
            <ul className="log-list">
              {problems.map((p) => (
                <li key={p.groupId + p.message}>{p.message}</li>
              ))}
            </ul>
          </>
        ) : null}

        <div className="card-actions" style={{ marginTop: 'var(--space-3)' }}>
          <button type="button" className="btn btn-brand" onClick={autoAssign}>
            Give everyone a group
          </button>
        </div>
        <p className="tile-sub">
          Moves as few people as it can: anyone with no group, anyone who speaks only Creole with
          nobody to translate, and — only if one group has ended up holding every bilingual speaker — enough of
          them that the other groups can take a Creole-only member too. Everybody else stays
          exactly where they are, and you can undo it.
        </p>
      </div>


      {/*
        One group at a time, chosen from a list.

        Five groups rendered as five full cards turns Setup into a page nobody
        scrolls to the bottom of, and the thing a leader actually wants is one
        group's worth of detail at a time.
      */}
      {groups.length > 0 ? (
        <div className="card" style={{ marginTop: 'var(--space-3)' }}>
          <div className="field">
            <label htmlFor="which-group">Show a group</label>
            <select
              id="which-group"
              value={showGroupId}
              onChange={(e) => setShowGroupId(e.target.value)}
            >
              <option value="">All of them</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} — {active.filter((p) => p.groupId === g.id).length} people
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      {/* Standing groups, with their leader. */}
      {groups
        .filter((g) => showGroupId === '' || g.id === showGroupId)
        .map((group) => {
        const members = active
          .filter((p) => p.groupId === group.id)
          .sort((a, b) => a.name.localeCompare(b.name))
        return (
          <div className="card" key={group.id} style={{ marginTop: 'var(--space-3)' }}>
            <div className="row-between">
              <h3>{group.name}</h3>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => removeGroup(group.id, group.name, members.length)}
              >
                Remove
              </button>
            </div>
            <p className="tile-sub">
              {members.length} {members.length === 1 ? 'person' : 'people'} ·{' '}
              {laneLabel(laneOf(members))}
            </p>

            {/*
              Shown, not edited. The leader is picked in "Before tonight" at the
              top of this screen, and that is the only place — a second dropdown
              here is how "there are two ways to add a small group" happened.
            */}
            <p className="tile-sub">
              Led by{' '}
              {active.find((p) => p.id === group.leaderId)?.name ?? 'nobody yet'} · set this under
              Before tonight
            </p>

            {members.length === 0 ? (
              <p className="tile-sub">Nobody in this group yet.</p>
            ) : (
              <ul className="log-list">
                {members.map((p) => (
                  <li key={p.id}>
                    {p.name}
                    {p.id === group.leaderId ? ' — leads this group' : ''}
                    <span className="log-when"> {LANGUAGE_LABELS[p.language]}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}

      <div className="card" style={{ marginTop: 'var(--space-3)' }}>
        <div className="card-actions">
          <label className="visually-hidden" htmlFor="new-small-group">
            New group name
          </label>
          <input
            id="new-small-group"
            value={newName}
            placeholder="New group name"
            onChange={(e) => setNewName(e.target.value)}
          />
          <button type="button" className="btn" onClick={addGroup} disabled={!newName.trim()}>
            Add a group
          </button>
        </div>

        {/*
          Sized from what actually happens, not from a round number. The average
          turnout over the last two months is the only honest basis for deciding
          how many groups a Wednesday needs.
        */}
        {typical > 0 ? (
          <>
            <p className="tile-sub" style={{ marginTop: 'var(--space-2)' }}>
              Recent Wednesdays averaged {typical} people. {suggested}{' '}
              {suggested === 1 ? 'group' : 'groups'} would be about{' '}
              {Math.round(typical / suggested)} each.
            </p>
            {groups.length < suggested ? (
              <div className="card-actions">
                <button type="button" className="btn" onClick={createSuggested}>
                  Create {suggested - groups.length} more, named Group{' '}
                  {String.fromCharCode(65 + groups.length)} onwards
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      {/* Tonight: whoever actually turned up, evened out. */}
      <h3 style={{ marginTop: 'var(--space-5)' }}>Tonight</h3>
      {present.length === 0 ? (
        <p className="card">Nobody has checked in yet tonight.</p>
      ) : (
        <>
          <p className="tile-sub">
            {present.length} here in {tonight.circles.length}{' '}
            {tonight.circles.length === 1 ? 'circle' : 'circles'}. Split as evenly as the language
            rule allows. Anybody marked as visiting is sitting outside their usual group just for
            tonight.
          </p>
          {tonight.problems.map((p) => (
            <p className="warn-banner" key={p}>
              {p}
            </p>
          ))}
          {tonight.notes.map((n) => (
            <p className="tile-sub" key={n}>
              {n}
            </p>
          ))}
          {tonight.circles.map((c) => (
            <div className="card" key={c.id} style={{ marginTop: 'var(--space-2)' }}>
              <h4>
                {c.name} · {c.members.length}
              </h4>
              <p className="tile-sub">
                {c.leaders.length > 0
                  ? `Led by ${c.leaders.map((p) => p.name).join(' and ')}`
                  : 'No leader set'}{' '}
                · {laneLabel(c.lane)}
              </p>
              <ul className="log-list">
                {c.members.map((p: Person) => (
                  <li key={p.id}>
                    {p.name}
                    {c.leaders.some((l) => l.id === p.id) ? ' — leading' : ''}
                    {c.visitors.includes(p) ? ' — visiting tonight' : ''}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </Collapsible>
  )
}
