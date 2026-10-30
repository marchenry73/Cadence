import { canJoin } from './smallGroups'
import { planCircles } from './circles'
import type { Person, SmallGroup } from '../store/types'

/**
 * What the door tells somebody about their small group, and how a guest gets
 * one in the first place.
 *
 * Guests used to be told nothing: a first-timer has no standing group, so the
 * confirmation screen simply left the line out, and they stood in the hall
 * while everyone else walked to a room. Now anybody without a group is given
 * one as they check in, and keeps it — the same group every week is the whole
 * point of having groups.
 */

/**
 * The standing group to give somebody who has none.
 *
 * The group with the fewest members that they can join without stranding a
 * Creole-only speaker, skipping any group not meeting tonight — putting a guest
 * in a group whose leader is away would send them to a room that is empty.
 * Ties break by name so the choice is the same on every tablet.
 */
export function pickStandingGroup(
  person: Person,
  roster: readonly Person[],
  groups: readonly SmallGroup[],
  away: ReadonlySet<string>,
): SmallGroup | null {
  const meeting = groups.filter((g) => !away.has(g.id))
  const pool = meeting.length > 0 ? meeting : [...groups]
  const active = roster.filter((p) => !p.archived && p.id !== person.id)

  return (
    pool
      .map((g) => ({
        group: g,
        members: active.filter((p) => p.groupId === g.id),
        leader: active.find((p) => p.id === g.leaderId) ?? null,
      }))
      .filter((x) => canJoin(person, x.members, x.leader))
      .sort(
        (a, b) =>
          a.members.length - b.members.length || a.group.name.localeCompare(b.group.name),
      )[0]?.group ?? null
  )
}

export type Announcement =
  /** Their own group, the same every week. Worth remembering. */
  | { kind: 'standing'; name: string }
  /** Their own group was only just given to them, as a guest. */
  | { kind: 'new'; name: string }
  /** Their own group is not meeting; this is where they sit tonight only. */
  | { kind: 'tonight'; name: string; usual: string }

/**
 * What to show at the door once somebody has checked in.
 *
 * `present` must already include `person`. Null means say nothing: small groups
 * are switched off tonight, or none exist.
 */
export function announceFor(
  person: Person,
  present: readonly Person[],
  roster: readonly Person[],
  groups: readonly SmallGroup[],
  away: ReadonlySet<string>,
  { enabled, justAssigned }: { enabled: boolean; justAssigned: boolean },
): Announcement | null {
  if (!enabled || groups.length === 0) return null
  const own = groups.find((g) => g.id === person.groupId)
  if (!own) return null

  if (!away.has(own.id)) {
    return { kind: justAssigned ? 'new' : 'standing', name: own.name }
  }

  /**
   * Their group is not meeting. Ask the same planner the leaders' screen uses,
   * so the door and the leader never disagree about where somebody sits.
   */
  const plan = planCircles(present, groups, away, roster)
  const circle = plan.circles.find((c) => c.members.some((m) => m.id === person.id))
  if (!circle) return null
  return { kind: 'tonight', name: circle.name, usual: own.name }
}
