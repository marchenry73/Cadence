import type { Language, Person, SmallGroup } from '../store/types'

/**
 * Putting people into small groups so that everyone can actually take part.
 *
 * THE RULE: every Creole-only speaker must have somebody in their group who can
 * translate for them.
 *
 * That is narrower than it used to be. The first version required everybody in
 * such a group to speak Creole, on the assumption that the group was held in
 * Creole. It is not: the groups are held in English, and bilingual people are
 * put alongside the Creole-only speakers precisely so they can translate — and
 * if a particular group decides it would rather work in Creole, it can. So an
 * English-only speaker sitting in that group breaks nothing, and the only thing
 * that genuinely strands a Creole-only speaker is having nobody beside them who
 * speaks both.
 *
 * Every screen asks the rule through the functions below. The check-in preview
 * used to carry its own copy of the old rule, which is exactly how a rule
 * change leaves one screen quietly enforcing the previous version.
 *
 * The second rule is quieter but matters as much week to week: an assignment
 * that already works is left alone. Being moved is what makes a small group
 * stop feeling like yours, so nothing here reshuffles for tidiness.
 */

export function speaksCreole(language: Language): boolean {
  return language === 'creole' || language === 'both'
}

export function speaksEnglish(language: Language): boolean {
  return language === 'english' || language === 'both'
}

/** Nobody has recorded what this person speaks. Not the same as "either". */
export function languageUnknown(language: Language): boolean {
  return language === ''
}

/** Somebody who cannot follow an English conversation without help. */
export function needsTranslator(language: Language): boolean {
  return language === 'creole'
}

/** Somebody who can carry a conversation across for them. */
export function canTranslate(language: Language): boolean {
  return language === 'both'
}

/**
 * Whether every Creole-only speaker in these members has a translator.
 *
 * The leader counts. A bilingual leader translating for their own group is the
 * most ordinary arrangement there is, and ignoring them would report a problem
 * with a group that is working fine.
 */
export function followable(members: readonly Person[], leader?: Person | null): boolean {
  if (!members.some((p) => needsTranslator(p.language))) return true
  if (leader && canTranslate(leader.language)) return true
  return members.some((p) => canTranslate(p.language))
}

/**
 * Could this person join these members without stranding anybody?
 *
 * Adding a person can only ever make things worse in one way — a Creole-only
 * speaker arriving where nobody can translate. Everyone else is welcome
 * anywhere.
 */
export function canJoin(
  person: Person,
  members: readonly Person[],
  leader?: Person | null,
): boolean {
  return followable([...members, person], leader)
}

/**
 * Could this person LEAVE these members without stranding anybody?
 *
 * The half the old rule never needed. When every member of a group spoke
 * Creole, removing one could not strand the rest. Now the bilingual members are
 * the translators, and moving the last of them out to even up the sizes would
 * leave the Creole-only speakers behind with nobody to help them.
 */
export function canLeave(
  person: Person,
  members: readonly Person[],
  leader?: Person | null,
): boolean {
  return followable(
    members.filter((p) => p.id !== person.id),
    leader,
  )
}

/**
 * What a group relies on, worked out from who is in it.
 *
 * "translated" — holds at least one Creole-only speaker, so it depends on
 *                having translators and must keep at least one.
 * "english"    — nobody needs translating.
 */
export type Lane = 'translated' | 'english'

export function laneOf(members: readonly Person[]): Lane {
  return members.some((p) => needsTranslator(p.language)) ? 'translated' : 'english'
}

export interface GroupProblem {
  groupId: string
  groupName: string
  /** Plain sentence naming who is left without a translator. */
  message: string
  /** The people who should move. */
  move: Person[]
}

/**
 * Groups where a Creole-only speaker has nobody to translate.
 *
 * Reported rather than silently corrected: moving somebody between small groups
 * is a pastoral decision, and a leader told "these two have nobody to translate
 * for them" can act on it in a way an app quietly reshuffling people cannot.
 */
export function languageProblems(
  people: readonly Person[],
  groups: readonly SmallGroup[],
): GroupProblem[] {
  const out: GroupProblem[] = []

  for (const group of groups) {
    const members = people.filter((p) => !p.archived && p.groupId === group.id)
    const leader = people.find((p) => p.id === group.leaderId) ?? null
    if (followable(members, leader)) continue

    const stranded = members.filter((p) => needsTranslator(p.language))
    out.push({
      groupId: group.id,
      groupName: group.name,
      message:
        `${group.name}: ${stranded.map((p) => p.name).join(', ')} ` +
        `${stranded.length === 1 ? 'speaks' : 'speak'} only Creole, and nobody in the group ` +
        `speaks both languages to translate.`,
      move: stranded,
    })
  }

  return out
}

export interface AssignmentResult {
  /** Person id to group id. Only people whose group should change appear. */
  changes: Map<string, string>
  /** Why the arrangement is not perfect, in plain sentences. */
  problems: string[]
  /** What each group ended up relying on. */
  lanes: Map<string, Lane>
}

/**
 * Fill in the gaps without disturbing what already works.
 *
 * Moves three kinds of person and no others: somebody with no group, a
 * Creole-only speaker with nobody to translate, and — only when one group has
 * ended up holding every bilingual speaker — enough of those to leave the other
 * groups able to take a Creole-only member too.
 */
export function assignGroups(
  people: readonly Person[],
  groups: readonly SmallGroup[],
): AssignmentResult {
  const changes = new Map<string, string>()
  const problems: string[] = []
  const lanes = new Map<string, Lane>()

  const active = people.filter((p) => !p.archived)

  if (groups.length === 0) {
    if (active.length > 0) {
      problems.push('There are no small groups yet. Add at least one before assigning anybody.')
    }
    return { changes, problems, lanes }
  }

  const members = new Map<string, Person[]>(groups.map((g) => [g.id, []]))
  const needsPlacing: Person[] = []

  const problemIds = new Set(
    languageProblems(active, groups).flatMap((p) => p.move.map((m) => m.id)),
  )

  // Somebody who leads a group belongs in it, whatever else is true.
  const leads = new Map<string, string>()
  for (const g of groups) if (g.leaderId) leads.set(g.leaderId, g.id)
  const leaderOf = (groupId: string): Person | null => {
    const id = groups.find((g) => g.id === groupId)?.leaderId
    return id ? (active.find((p) => p.id === id) ?? null) : null
  }

  for (const person of active) {
    const ownGroup = leads.get(person.id)
    if (ownGroup) {
      members.get(ownGroup)?.push(person)
      if (person.groupId !== ownGroup) changes.set(person.id, ownGroup)
      continue
    }
    const bucket = members.get(person.groupId)
    if (!bucket || problemIds.has(person.id)) {
      needsPlacing.push(person)
      continue
    }
    bucket.push(person)
  }

  /**
   * How many bilingual people the translated groups may hold between them.
   *
   * Left unbounded, every bilingual speaker ends up in one group and no other
   * group can ever take a Creole-only person. Half keeps the translated group
   * well stocked — which is the whole point of it — while leaving a translator
   * or two everywhere else.
   */
  const bilingualTotal = active.filter((p) => canTranslate(p.language)).length
  const bilingualBudget = Math.max(1, Math.ceil(bilingualTotal / 2))

  /**
   * Release the surplus a translated group is hoarding. Only the surplus moves,
   * and never the last translator a group's own Creole-only speakers rely on.
   */
  for (const group of groups) {
    const inside = members.get(group.id) ?? []
    if (laneOf(inside) !== 'translated') continue
    if (groups.length < 2) continue
    const movable = inside.filter((p) => canTranslate(p.language) && !leads.has(p.id))
    const surplus = movable.length - bilingualBudget
    if (surplus <= 0) continue

    const moving = movable.slice(0, surplus)
    const staying = inside.filter((p) => !moving.includes(p))
    // Never strip the group of every translator.
    if (!followable(staying, leaderOf(group.id))) continue
    members.set(group.id, staying)
    needsPlacing.push(...moving)
  }

  const sizeOf = (id: string): number => members.get(id)?.length ?? 0
  const bilingualsIn = (id: string): number =>
    (members.get(id) ?? []).filter((p) => canTranslate(p.language)).length
  const creoleOnlyIn = (id: string): number =>
    (members.get(id) ?? []).filter((p) => needsTranslator(p.language)).length
  const isTranslated = (id: string): boolean => laneOf(members.get(id) ?? []) === 'translated'

  function put(person: Person, groupId: string): void {
    members.get(groupId)?.push(person)
    if (person.groupId !== groupId) changes.set(person.id, groupId)
  }

  // 1. Creole-only speakers, into a group that can already translate for them.
  //    Prefer groups already holding Creole-only speakers: the translators
  //    were gathered there on purpose.
  const waiting: Person[] = []
  for (const person of needsPlacing.filter((p) => needsTranslator(p.language))) {
    const target = groups
      .filter((g) => canJoin(person, members.get(g.id) ?? [], leaderOf(g.id)))
      .sort(
        (a, b) =>
          Number(isTranslated(b.id)) - Number(isTranslated(a.id)) || sizeOf(a.id) - sizeOf(b.id),
      )[0]
    if (target) put(person, target.id)
    else waiting.push(person)
  }

  // Nobody can translate for these yet. Seat them where the most Creole-only
  // speakers already are, so one translator placed below covers them all.
  for (const person of waiting) {
    const target = [...groups].sort(
      (a, b) => creoleOnlyIn(b.id) - creoleOnlyIn(a.id) || sizeOf(a.id) - sizeOf(b.id),
    )[0]
    if (target) put(person, target.id)
  }

  // 2. English-only and unrecorded: anywhere. The groups are held in English.
  for (const person of needsPlacing.filter(
    (p) => !needsTranslator(p.language) && !canTranslate(p.language),
  )) {
    const target = [...groups].sort((a, b) => sizeOf(a.id) - sizeOf(b.id))[0]
    if (target) put(person, target.id)
  }

  // 3. Bilingual people. First wherever a Creole-only speaker has nobody, then
  //    spread, keeping the translated groups within their share.
  for (const person of needsPlacing.filter((p) => canTranslate(p.language))) {
    const stranded = groups.find((g) => !followable(members.get(g.id) ?? [], leaderOf(g.id)))
    if (stranded) {
      put(person, stranded.id)
      continue
    }

    const inTranslated = groups
      .filter((g) => isTranslated(g.id))
      .reduce((n, g) => n + bilingualsIn(g.id), 0)

    const options = groups.filter((g) => !isTranslated(g.id) || inTranslated < bilingualBudget)
    const pool = options.length > 0 ? options : [...groups]
    const target = pool.sort((a, b) => sizeOf(a.id) - sizeOf(b.id))[0]
    if (target) put(person, target.id)
  }

  for (const group of groups) {
    const inside = members.get(group.id) ?? []
    lanes.set(group.id, laneOf(inside))
    if (!followable(inside, leaderOf(group.id))) {
      const stranded = inside.filter((p) => needsTranslator(p.language))
      problems.push(
        `${group.name}: nobody can translate for ${stranded.map((p) => p.name).join(', ')}. ` +
          `Record somebody in that group as speaking both languages, or move them.`,
      )
    }
  }

  const unknownCount = active.filter((p) => languageUnknown(p.language)).length
  if (unknownCount > 0) {
    problems.push(
      `${unknownCount} ${unknownCount === 1 ? 'person has' : 'people have'} no language recorded. ` +
        `If any of them speaks only Creole, nobody will know to seat a translator beside them.`,
    )
  }

  return { changes, problems, lanes }
}

export const LANGUAGE_LABELS: Record<Language, string> = {
  '': 'Not recorded',
  creole: 'Creole only',
  english: 'English only',
  both: 'Creole and English',
}

export const LANGUAGE_CHOICES: Language[] = ['', 'creole', 'english', 'both']

/** How a group is described to a leader. */
export function laneLabel(lane: Lane): string {
  return lane === 'translated' ? 'English, translated for Creole speakers' : 'English'
}

export interface TonightGroup {
  group: SmallGroup
  members: Person[]
  lane: Lane
  /** People here who are not in their usual group. */
  visitors: Person[]
}

export interface TonightPlan {
  groups: TonightGroup[]
  /** People present with nowhere they could be seated with a translator. */
  unplaced: Person[]
  problems: string[]
}

/**
 * Split the people who actually turned up into even groups.
 *
 * Everybody starts in their own group, and only the minimum number move to
 * level the sizes. Movers are chosen so nobody is stranded on either end: a
 * Creole-only speaker never arrives where nobody translates, and the last
 * translator never leaves the people relying on them.
 */
export function balanceTonight(
  present: readonly Person[],
  groups: readonly SmallGroup[],
): TonightPlan {
  const problems: string[] = []
  if (groups.length === 0) {
    return {
      groups: [],
      unplaced: [...present],
      problems: present.length > 0 ? ['There are no small groups to split into.'] : [],
    }
  }

  /**
   * A group's leader is in that group and no other. A leader standing in
   * another group's circle is not an uneven split, it is a group with nobody
   * leading it.
   */
  const leads = new Map<string, string>()
  for (const g of groups) if (g.leaderId) leads.set(g.leaderId, g.id)
  const leaderOf = (groupId: string): Person | null => {
    const id = groups.find((g) => g.id === groupId)?.leaderId
    return id ? (present.find((p) => p.id === id) ?? null) : null
  }

  const home = new Map<string, Person[]>(groups.map((g) => [g.id, []]))
  const homeless: Person[] = []
  for (const person of present) {
    const ownGroup = leads.get(person.id)
    if (ownGroup) {
      home.get(ownGroup)?.push(person)
      continue
    }
    const bucket = home.get(person.groupId)
    if (bucket) bucket.push(person)
    else homeless.push(person)
  }

  const sizeOf = (id: string): number => home.get(id)?.length ?? 0

  // Hardest to place first: a Creole-only speaker has the fewest options.
  for (const person of [...homeless].sort((a, b) => movability(a) - movability(b))) {
    const target = groups
      .filter((g) => canJoin(person, home.get(g.id) ?? [], leaderOf(g.id)))
      .sort((a, b) => sizeOf(a.id) - sizeOf(b.id))[0]
    if (target) home.get(target.id)?.push(person)
  }

  const placed = new Set(groups.flatMap((g) => (home.get(g.id) ?? []).map((p) => p.id)))
  const unplaced = homeless.filter((p) => !placed.has(p.id))
  if (unplaced.length > 0) {
    problems.push(
      `${unplaced.map((p) => p.name).join(', ')} could not be seated anywhere with somebody to translate.`,
    )
  }

  levelSizes(
    groups.map((g) => g.id),
    home,
    leads,
    leaderOf,
    present.length,
  )

  const built: TonightGroup[] = groups.map((group) => {
    const members = (home.get(group.id) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name))
    return {
      group,
      members,
      lane: laneOf(members),
      visitors: members.filter((p) => p.groupId !== group.id),
    }
  })

  return { groups: built, unplaced, problems }
}

/**
 * Move one person at a time from the largest group to the smallest until they
 * are within one of each other, which is as even as an odd headcount allows.
 *
 * Shared by the ordinary split and by the leader-away redistribution, so the
 * two cannot drift into different ideas of "even".
 */
export function levelSizes(
  ids: readonly string[],
  home: Map<string, Person[]>,
  leads: ReadonlyMap<string, string>,
  leaderOf: (groupId: string) => Person | null,
  headcount: number,
): void {
  const sizeOf = (id: string): number => home.get(id)?.length ?? 0
  const guard = headcount + ids.length + 1
  for (let pass = 0; pass < guard; pass++) {
    const sorted = [...ids].sort((a, b) => sizeOf(b) - sizeOf(a))
    const biggest = sorted[0]
    const smallest = sorted[sorted.length - 1]
    if (biggest === undefined || smallest === undefined || biggest === smallest) break
    if (sizeOf(biggest) - sizeOf(smallest) <= 1) break

    const from = home.get(biggest) ?? []
    const to = home.get(smallest) ?? []
    const mover = from
      .filter((p) => !leads.has(p.id))
      .filter((p) => canJoin(p, to, leaderOf(smallest)))
      .filter((p) => canLeave(p, from, leaderOf(biggest)))
      .sort((a, b) => movability(b) - movability(a))[0]
    if (!mover) break

    home.set(
      biggest,
      from.filter((p) => p.id !== mover.id),
    )
    to.push(mover)
  }
}

/**
 * How freely a person can be moved. Higher is easier.
 *
 * English-only people constrain nothing any more, so they move first. A
 * bilingual person may be somebody's translator, so they move only once the
 * others have. A Creole-only speaker moves last of all — their options are the
 * narrowest, and shuffling them is what strands somebody.
 */
export function movability(person: Person): number {
  if (person.language === 'english') return 3
  if (person.language === '') return 2
  if (person.language === 'both') return 1
  return 0
}
