import {
  canJoin,
  canTranslate,
  followable,
  laneOf,
  levelSizes,
  needsTranslator,
} from './smallGroups'
import type { Lane } from './smallGroups'
import type { ISODate, Person, Settings, SmallGroup } from '../store/types'

/**
 * Which small groups actually meet tonight, and who sits where.
 *
 * The standing groups are the crew — the same people week after week, which is
 * the only thing that makes a small group feel like yours. What changes from
 * night to night is whether each group's leader is in the building. A group
 * whose leader is away does not meet; its people are spread evenly across the
 * groups that do, following the language rule, and go back to their own group
 * the following week.
 *
 * Nothing here ever changes anybody's standing group.
 */

export interface Circle {
  /** Stable across renders, so rows do not reorder under a leader's finger. */
  id: string
  name: string
  /** The standing group this circle is. Kept as a list for the screens. */
  from: SmallGroup[]
  members: Person[]
  lane: Lane
  /** People here who are not in their own group tonight. */
  visitors: Person[]
  /** Who leads this circle. */
  leaders: Person[]
}

export interface CirclePlan {
  circles: Circle[]
  unplaced: Person[]
  problems: string[]
  /** Plain sentences explaining what was folded in, and where. */
  notes: string[]
}

/**
 * The groups whose leader is away TONIGHT.
 *
 * Tied to a date so it clears itself: a leader who is away this Wednesday is
 * not away next Wednesday, and a setting that had to be remembered and undone
 * every week would sooner or later be left on by mistake.
 */
export function awayTonight(settings: Pick<Settings, 'awayTonight'>, today: ISODate): Set<string> {
  const away = settings.awayTonight
  if (!away || away.date !== today) return new Set()
  return new Set(away.groupIds)
}

/**
 * Build tonight's circles from whoever is here.
 *
 * @param away   ids of standing groups whose leader is away tonight
 * @param roster everyone on file, used to name a leader who is not in the room
 * @param context "tonight" for whoever has checked in, "roster" for the
 *                what-if preview before anyone arrives; changes wording only
 */
export function planCircles(
  present: readonly Person[],
  groups: readonly SmallGroup[],
  away: ReadonlySet<string> = new Set(),
  roster: readonly Person[] = present,
  context: 'tonight' | 'roster' = 'tonight',
): CirclePlan {
  const problems: string[] = []
  const notes: string[] = []

  if (groups.length === 0) {
    return {
      circles: [],
      unplaced: [...present],
      problems: present.length > 0 ? ['There are no small groups to split into.'] : [],
      notes: [],
    }
  }

  let running = groups.filter((g) => !away.has(g.id))
  if (running.length === 0) {
    /**
     * Every leader marked away. Refusing to seat anybody would be worse than
     * useless on the night, so everyone stays in their own group and the leader
     * is told plainly.
     */
    notes.push('Every leader is marked away, so everybody stays in their own group.')
    running = [...groups]
  }
  const runningIds = new Set(running.map((g) => g.id))

  const leads = new Map<string, string>()
  for (const g of running) if (g.leaderId) leads.set(g.leaderId, g.id)
  const leaderOf = (groupId: string): Person | null => {
    const id = groups.find((g) => g.id === groupId)?.leaderId
    return id ? (roster.find((p) => p.id === id) ?? null) : null
  }

  const home = new Map<string, Person[]>(running.map((g) => [g.id, []]))
  const toPlace: Person[] = []
  for (const person of present) {
    const leading = leads.get(person.id)
    if (leading) {
      home.get(leading)?.push(person)
      continue
    }
    if (runningIds.has(person.groupId)) home.get(person.groupId)?.push(person)
    else toPlace.push(person)
  }

  const sizeOf = (id: string): number => home.get(id)?.length ?? 0
  const isTranslated = (id: string): boolean => laneOf(home.get(id) ?? []) === 'translated'
  const put = (person: Person, id: string): void => {
    home.get(id)?.push(person)
  }

  /**
   * Spread the people whose group is not meeting, in the order that strands
   * nobody: Creole-only speakers first, into a group with a translator; then
   * everybody who needs nothing; then the bilingual people, who go first to
   * any group left without a translator and otherwise wherever is smallest.
   */
  const unplaced: Person[] = []
  for (const person of toPlace.filter((p) => needsTranslator(p.language))) {
    const target = running
      .filter((g) => canJoin(person, home.get(g.id) ?? [], leaderOf(g.id)))
      .sort(
        (a, b) =>
          Number(isTranslated(b.id)) - Number(isTranslated(a.id)) || sizeOf(a.id) - sizeOf(b.id),
      )[0]
    if (target) put(person, target.id)
    else unplaced.push(person)
  }

  for (const person of toPlace.filter(
    (p) => !needsTranslator(p.language) && !canTranslate(p.language),
  )) {
    const target = [...running].sort((a, b) => sizeOf(a.id) - sizeOf(b.id))[0]
    if (target) put(person, target.id)
  }

  for (const person of toPlace.filter((p) => canTranslate(p.language))) {
    const short = running.find((g) => !followable(home.get(g.id) ?? [], leaderOf(g.id)))
    const target = short ?? [...running].sort((a, b) => sizeOf(a.id) - sizeOf(b.id))[0]
    if (target) put(person, target.id)
  }

  // A Creole-only speaker with nowhere to go still has to sit somewhere. Seat
  // them where a translator is most likely to turn up, and say so.
  for (const person of unplaced) {
    const target = [...running].sort(
      (a, b) => Number(isTranslated(b.id)) - Number(isTranslated(a.id)),
    )[0]
    if (target) put(person, target.id)
  }

  levelSizes(
    running.map((g) => g.id),
    home,
    leads,
    leaderOf,
    present.length,
  )

  const folded = groups.filter((g) => !runningIds.has(g.id))
  if (folded.length > 0) {
    const moved = toPlace.filter((p) => folded.some((g) => g.id === p.groupId)).length
    notes.push(
      `${folded.map((g) => g.name).join(', ')} ${folded.length === 1 ? 'is' : 'are'} not meeting` +
        (context === 'tonight'
          ? moved > 0
            ? ` — ${moved} ${moved === 1 ? 'person is' : 'people are'} spread across the others.`
            : '.'
          : ' — their people are spread across the others.'),
    )
  }

  const idle = running.filter((g) => sizeOf(g.id) === 0)
  if (idle.length > 0) {
    notes.push(
      `${idle.map((g) => g.name).join(', ')} ${idle.length === 1 ? 'has' : 'have'} ` +
        `${context === 'tonight' ? 'nobody here tonight' : 'nobody in them yet'}.`,
    )
  }

  const circles: Circle[] = running
    .map((group) => {
      const members = (home.get(group.id) ?? [])
        .slice()
        .sort((x, y) => x.name.localeCompare(y.name))
      const leader = leaderOf(group.id)
      if (!followable(members, leader)) {
        const stranded = members.filter((p) => needsTranslator(p.language))
        problems.push(
          `${group.name}: nobody here can translate for ${stranded.map((p) => p.name).join(', ')}.`,
        )
      }
      return {
        id: group.id,
        name: group.name,
        from: [group],
        members,
        lane: laneOf(members),
        visitors: members.filter((p) => p.groupId !== group.id),
        leaders: leader ? [leader] : [],
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  return { circles, unplaced: [], problems, notes }
}
