import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '../../router'
import { useStore } from '../../store/StoreProvider'
import { useKeys } from '../../store/KeyProvider'
import { findByName } from '../../store/reducer'
import { attendedCount, lastSeen } from '../../store/derive'
import { newId } from '../../lib/id'
import { longDate, parseISO, todayISO } from '../../lib/dates'
import { titleCaseName } from '../../lib/names'
import { isMeetingDay, meetingDaysLabel } from '../../lib/meeting'
import { firstName, initials, matchNamePartsScored, presentIds, sortByRecencyWithinTier } from './matching'
import { contactFieldsFor, contactPatch, contactPrompt } from './contactFields'
import { markOpened, readOpenedAt, shouldAsk } from '../../lib/nightOpened'
import { TonightSetupCard } from '../App/TonightSetupCard'
import { announceFor, pickStandingGroup } from '../../lib/doorGroup'
import type { Announcement } from '../../lib/doorGroup'
import { awayTonight } from '../../lib/circles'
import type { Person } from '../../store/types'
import type { SaveStatus } from '../../db/persist'
import { SignInPrompt } from './SignInPrompt'
import './checkin.css'

const REMEMBERED_KEY = 'caya.rememberedPerson'

interface Done {
  person: Person
  visitNumber: number
  firstTimer: boolean
  prayerCaptured: boolean
  date: string
  /** What to tell them about their small group, or null to say nothing. */
  announcement: Announcement | null
}

export function CheckInScreen() {
  const { state, dispatch, ready, saveStatus, commitNow } = useStore()
  const { encrypt } = useKeys()
  const { people, sessions, settings } = state
  /**
   * A clock that moves. The screen stays mounted all evening on a door tablet,
   * so anything decided from the time — which day it is, whether the setup
   * questions are still due, whether 8pm has passed — has to be re-read rather
   * than computed once when the page loaded. Reading it once is precisely why
   * a question answered at midnight was never asked again at 2pm.
   */
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(tick)
  }, [])
  const today = todayISO(now)

  const [firstNameInput, setFirstNameInput] = useState('')
  const [lastNameInput, setLastNameInput] = useState('')
  const [contact, setContact] = useState('')
  const [phone, setPhone] = useState('')
  const [prayer, setPrayer] = useState('')
  const [done, setDone] = useState<Done | null>(null)
  // Who was picked from the suggestions. While this is set the list is hidden,
  // because leaving it up after a tap makes it unclear anything happened.
  const [chosen, setChosen] = useState<Person | null>(null)
  // Set only when somebody taps "Add it" or "Change" against their own name.
  const [editing, setEditing] = useState(false)
  // Whether tonight's questions have been answered on this tablet.
  const [openedAt, setOpenedAt] = useState<number | null>(() => readOpenedAt())
  const prayerRef = useRef<HTMLTextAreaElement>(null)

  const [rememberedId, setRememberedId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(REMEMBERED_KEY)
    } catch {
      return null
    }
  })

  const here = useMemo(() => presentIds(sessions, today), [sessions, today])

  const remembered = useMemo(() => {
    if (settings.kiosk || !rememberedId) return null
    const person = people.find((p) => p.id === rememberedId && !p.archived)
    if (!person || here.has(person.id)) return null
    return person
  }, [people, rememberedId, here, settings.kiosk])


  const typedName = titleCaseName(
    [firstNameInput.trim(), lastNameInput.trim()].filter(Boolean).join(' '),
  )

  const allMatches = useMemo(
    () =>
      // Recency decides the order WITHIN a rank, never across one: a close-spelling
      // guess must not outrank a name that actually starts with what was typed.
      sortByRecencyWithinTier(matchNamePartsScored(people, firstNameInput, lastNameInput), sessions),
    [people, firstNameInput, lastNameInput, sessions],
  )

  // Typing again brings the list back; tapping a name puts it away.
  const matches = chosen ? [] : allMatches

  const typedMatchesNobody = typedName.length > 0 && allMatches.length === 0
  // A first-time guest is the only person asked for a phone or email, and only
  // once they have given enough of a name for us to be sure we do not know them.
  const looksNew = typedMatchesNobody && firstNameInput.trim().length >= 2
  const showFirstTimeHint = looksNew

  /**
   * A new face gets boxes; somebody who tapped their own name gets one line.
   *
   * `editing` is what separates them. Until it is set, a known person sees no
   * field at all — just the offer — so the ordinary path is tap your name, tap
   * Check in, and nothing else is on the screen to read.
   */
  const prompt = chosen ? contactPrompt(chosen, settings.contactMode) : null
  const newFaceFields = contactFieldsFor(looksNew, settings.contactMode)

  const showEmailField = chosen ? editing && (prompt?.fields.email ?? false) : newFaceFields.email
  const showPhoneField = chosen ? editing && (prompt?.fields.phone ?? false) : newFaceFields.phone

  // The confirmation returns to the form on its own so the tablet is ready for
  // the next person without anyone touching it.
  useEffect(() => {
    if (!done) return
    const ms = settings.kiosk ? 3500 : 9000
    const timer = setTimeout(() => setDone(null), ms)
    return () => clearTimeout(timer)
  }, [done, settings.kiosk])

  const away = awayTonight(settings, today)

  /**
   * Give somebody with no small group one as they arrive, and keep it.
   *
   * Guests used to be told nothing — a first-timer has no group, so the line
   * was simply left out while everybody else walked to a room. Returns the id
   * given, or '' when groups are off tonight or none exist.
   */
  function assignIfNeeded(person: Person): string {
    if (!settings.announceGroups || settings.groups.length === 0) return ''
    if (settings.groups.some((g) => g.id === person.groupId)) return ''
    return pickStandingGroup(person, people, settings.groups, away)?.id ?? ''
  }

  function announcementFor(person: Person, justAssigned: boolean): Announcement | null {
    const present = [...people.filter((p) => here.has(p.id) && p.id !== person.id), person]
    return announceFor(person, present, [...people.filter((p) => p.id !== person.id), person], settings.groups, away, {
      enabled: settings.announceGroups,
      justAssigned,
    })
  }

  /**
   * The name of someone's standing small group, or '' when they should not be
   * told one.
   *
   * Empty on a night the leader has switched small groups off. Some weeks there
   * is a guest speaker or a joint session and no circles at all; showing "Your
   * small group: Group B" on one of those sends thirty people looking for a room
   * that is not happening, which is worse than saying nothing. Attendance is
   * still recorded exactly the same — this changes what is displayed, not what
   * is stored.
   */
  function groupNameFor(person: Person): string {
    if (!settings.announceGroups) return ''
    return settings.groups.find((g) => g.id === person.groupId)?.name ?? ''
  }

  /**
   * Empty every field, including the ones nobody can see.
   *
   * The boxes are React state rather than DOM, so they survive a person
   * walking away. Leaving them filled means the next person at the door is
   * shown the last person’s email — and has it written onto their own record if
   * theirs happens to be blank.
   */
  function clearForm(): void {
    setFirstNameInput('')
    setLastNameInput('')
    setChosen(null)
    setEditing(false)
    setContact('')
    setPhone('')
    setPrayer('')
  }

  function completeCheckIn(person: Person, isFirstTimer: boolean, justAssigned = false): void {
    /**
     * Nothing may be written before the database has finished loading. The
     * reducer's hydrate action REPLACES the whole state, so a check-in accepted
     * during those first moments is silently discarded when hydration lands —
     * the screen says "You're checked in", the person walks away, and the record
     * never existed. The form is disabled until ready; this is the backstop.
     */
    if (!ready) return

    const at = Date.now()
    // A check-in must reach the database now, not in 400ms. Someone reloads, or
    // the tablet sleeps, and the debounce window is exactly where a night's last
    // check-in would be lost.
    commitNow()
    dispatch({ type: 'checkIn', personId: person.id, date: today, at, by: '' })

    /**
     * Somebody who walks through the door is not archived, whatever the roster
     * said a minute ago. Leaving the flag set counts them in every statistic
     * while hiding them from every leader screen, so the one person who most
     * obviously came back becomes the one nobody can find.
     */
    if (person.archived) {
      dispatch({ type: 'setArchived', id: person.id, archived: false })
    }

    const text = prayer.trim()
    if (text) {
      // Encrypted with the group public key. The check-in screen can write a
      // request but has no way to read one back.
      const prayerId = newId()
      void encrypt(text).then((sealed) => {
        dispatch({
          type: 'addPrayer',
          id: prayerId,
          pid: person.id,
          name: person.name,
          text: sealed,
          at,
          by: '',
        })
      })
    }

    try {
      localStorage.setItem(REMEMBERED_KEY, person.id)
    } catch {
      // A device with storage disabled simply never gets the welcome-back button.
    }
    setRememberedId(person.id)

    setDone({
      person,
      // The session write has not been applied to state yet, so count it here.
      visitNumber: attendedCount(sessions, person.id) + 1,
      firstTimer: isFirstTimer,
      prayerCaptured: text.length > 0,
      date: today,
      announcement: announcementFor(person, justAssigned),
    })
    clearForm()
  }

  /**
   * A tap on a matched name. Never submits on its own.
   *
   * It used to check somebody in the instant their name was touched, which is
   * one mis-tap away from marking the wrong person present — and there are two
   * Cherys and two Jeans on this roster. Now the tap only chooses; the card that
   * appears shows who was chosen, and Check in is a second, deliberate action.
   */
  function pickPerson(person: Person): void {
    const parts = person.name.trim().split(/\s+/)
    setFirstNameInput(parts[0] ?? person.name)
    setLastNameInput(parts.slice(1).join(' '))
    /**
     * Whatever the last person typed goes with them.
     *
     * These boxes are state, not DOM, so without this the email somebody
     * entered a minute ago is still sitting there when the next person taps
     * their own name — shown to them, and saved onto their record if the
     * record happened to have a gap. A door tablet is used by thirty people in
     * ten minutes; anything that carries over is a mix-up waiting to happen.
     */
    setContact('')
    setPhone('')
    setPrayer('')
    setChosen(person)
    if (settings.askPrayer) prayerRef.current?.focus()
  }

  function submit(event: React.FormEvent): void {
    event.preventDefault()
    // Same reason as completeCheckIn: writing before hydration loses the record.
    if (!ready) return
    const typed = typedName
    if (!typed) return

    const existing = chosen ?? findByName(people, typed)
    if (existing) {
      /**
       * Fill gaps only. Never overwrite a number already on file with whatever
       * is in the box: the box is blank for anyone whose record is complete, and
       * writing that blank back would quietly erase the contact details the
       * follow-up queue depends on.
       */
      /**
       * Replacing is allowed only when this person opened the form against
       * their own name. Everywhere else a blank or stale box must never
       * overwrite what is on file.
       */
      const replacing = editing && chosen?.id === existing.id && prompt?.missing === false
      const patch = contactPatch(existing, contact, phone, replacing)
      if (patch.email !== undefined || patch.phone !== undefined) {
        dispatch({ type: 'updatePerson', id: existing.id, patch })
      }

      // Somebody we know who has never been given a group gets one now.
      const given = assignIfNeeded(existing)
      const current = given ? { ...existing, groupId: given } : existing
      if (given) dispatch({ type: 'updatePerson', id: existing.id, patch: { groupId: given } })

      if (here.has(existing.id)) {
        setDone({
          person: current,
          visitNumber: attendedCount(sessions, existing.id),
          firstTimer: false,
          prayerCaptured: false,
          date: today,
          announcement: announcementFor(current, given !== ''),
        })
        // Already-here still has to clear the form. It is the one path that
        // returned without doing so, which left the boxes filled for whoever
        // walked up next.
        clearForm()
        return
      }
      completeCheckIn(current, false, given !== '')
      return
    }

    const id = newId()
    /**
     * A new person may only be given details the new-face form actually asked
     * for. Anything else sitting in state was typed against somebody else's
     * name, and attaching it here is how one person's phone number ends up on
     * another person's record.
     */
    const email = newFaceFields.email ? contact.trim() : ''
    const phoneNumber = newFaceFields.phone ? phone.trim() : ''
    const guest: Person = {
      id,
      name: typed,
      preferred: '',
      phone: phoneNumber,
      email,
      birthday: '',
      school: '',
      groupId: '',
      language: '',
      ministryLeader: false,
      tags: [],
      notes: '',
      firstSeen: today,
      archived: false,
      followups: [],
      snoozedUntil: '',
    }
    // A first-timer is given a small group as they arrive, and keeps it.
    const groupId = assignIfNeeded(guest)
    dispatch({
      type: 'addPerson',
      id,
      name: typed,
      phone: phoneNumber,
      email,
      firstSeen: today,
      groupId,
    })
    completeCheckIn(
      {
        id,
        name: typed,
        preferred: '',
        phone: phoneNumber,
        email,
        birthday: '',
        school: '',
        groupId,
        language: '',
        ministryLeader: false,
        tags: [],
        notes: '',
        firstSeen: today,
        archived: false,
        followups: [],
        snoozedUntil: '',
      },
      true,
      groupId !== '',
    )
  }

  const countTonight = here.size
  const openTonight = isMeetingDay(today, settings)
  /**
   * Whether to put the night's questions up first. Asked from 6am until 8pm on
   * a meeting day, until answered, and never once the room has people in it.
   * The rules live in src/lib/nightOpened.ts, where they are tested by the hour.
   */
  const needsOpening = shouldAsk(now, openedAt, {
    meetingToday: openTonight,
    anyoneHere: here.size > 0,
  })

  /**
   * Open today, but not because today is one of the group meeting days — so a
   * leader opened it by hand for a one-off event.
   */
  const openedAsSpecial =
    openTonight && !settings.meetingDays.includes(parseISO(today).getDay())

  if (done) {
    return <Confirmation done={done} saveStatus={saveStatus} onAgain={() => setDone(null)} />
  }

  // Closed on a day the group does not meet. Not impossible — a leader can open
  // a one-off date in Setup — but deliberately awkward, because a stray sign-in
  // creates a gathering that breaks every streak and attendance figure.
  if (!openTonight) {
    return (
      <div className="checkin">
        <SignInPrompt />
        <header className="checkin-head">
          <h1>{settings.group}</h1>
          <p className="checkin-date">{longDate(today)}</p>
        </header>
        <div className="closed-card">
          <h2>No gathering tonight</h2>
          <p>
            We meet on {meetingDaysLabel(settings)}. Check-in opens again then.
          </p>
          <p className="tile-sub">
            Having a special event today? A leader can open tonight from Setup.
          </p>
        </div>
        <footer className="checkin-footer">
          {/*
            The build number, where anyone can read it without signing in.
            After an update that appears not to have taken, this is the one fact
            that settles whether the new code is actually running.
          */}
          <span className="count">Closed · v{__APP_VERSION__}</span>
          <Link to="/signin" className="leader-link">
            Sign in
          </Link>
          <Link to="/leaders" className="leader-link">
            Leader sign-in
          </Link>
        </footer>
      </div>
    )
  }

  /**
   * The night's questions, asked once, before the doors open.
   *
   * A leader arrives early, opens the tablet, and is asked the three things
   * that change week to week: are we doing small groups, how many circles, who
   * is leading. Putting them in Setup meant nobody found them — behind a
   * passcode, a scroll and a collapsed row — and a question nobody is asked is
   * a question nobody answers.
   *
   * It is skipped entirely once somebody has checked in: arriving at a half-full
   * room and being asked to configure the evening is worse than not being asked
   * at all, and by then the answer is already visible in the room.
   */
  if (needsOpening) {
    return (
      <div className="checkin checkin-opening">
        <SignInPrompt />
        <header className="checkin-head">
          <h1>{settings.group}</h1>
          <p className="checkin-date">{longDate(today)}</p>
        </header>
        <TonightSetupCard
          heading="Before you open the doors"
          intro="Two or three questions about tonight, asked once. Everything here can be changed later in Setup."
          onToast={() => {}}
          onDone={() => {
            const answeredAt = Date.now()
            markOpened(answeredAt)
            setOpenedAt(answeredAt)
          }}
        />
        <footer className="checkin-footer">
          <span className="count">Not open yet · v{__APP_VERSION__}</span>
          <Link to="/signin" className="leader-link">
            Sign in
          </Link>
          <Link to="/leaders" className="leader-link">
            Leader sign-in
          </Link>
        </footer>
      </div>
    )
  }

  return (
    <div className="checkin">
      <SignInPrompt />
      <header className="checkin-head">
        <h1>{settings.group}</h1>
        <p className="checkin-date">{longDate(today)}</p>
      </header>

      {/*
        Say so when today is open only because somebody opened it.

        A one-off date stays open until it is closed again, and an open Saturday
        is indistinguishable from a normal Wednesday once you are looking at the
        screen — so it reads as the weekday rule having stopped working. Naming
        it is the difference between a setting and a fault.
      */}
      {openedAsSpecial ? (
        <p className="checkin-special" role="status">
          Open for a special event today. It closes again by itself tomorrow, or a leader can
          close it now in Setup.
        </p>
      ) : null}

      {remembered ? (
        <button type="button" className="welcome-back" onClick={() => pickPerson(remembered)}>
          <span className="welcome-back-lead">Welcome back</span>
          <span className="welcome-back-name">Check in as {firstName(remembered)}</span>
        </button>
      ) : null}

      {/*
        The roster is deliberately not shown on arrival. Anyone standing at the
        door would otherwise be able to read who does and does not come to this
        group, which is not theirs to know. Names appear only once someone has
        typed enough of their own name to match it.
      */}

      {ready && people.length === 0 ? (
        <p className="first-run">
          Nobody is on the roster yet. Type a name and tap Check in — everyone is added the first
          time they sign in. A leader can import an existing list from Setup.
        </p>
      ) : null}

      <form onSubmit={submit} noValidate>
        {/*
          The matches sit above the fields, not below them. On a tablet the
          on-screen keyboard covers the bottom half of the screen while someone
          is typing, which is exactly when these need to be readable.
        */}
        {matches.length > 0 ? (
          <ul className="matches matches-above">
            {matches.map((person) => {
              const seen = lastSeen(sessions, person.id)
              const isHere = here.has(person.id)
              return (
                <li key={person.id}>
                  <button type="button" className="match-row" onClick={() => pickPerson(person)}>
                    <span className="avatar" aria-hidden="true">
                      {initials(person)}
                    </span>
                    <span className="match-name">{person.name}</span>
                    {isHere ? (
                      <span className="pill pill-here">Here</span>
                    ) : seen ? (
                      <span className="pill">last {seen.slice(5).replace('-', '/')}</span>
                    ) : null}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : null}

        {/*
          Who you just tapped, so a mis-tap is caught before it becomes a
          record. Name and group only — see the note on needsEmail above for
          why no contact details are shown back on a shared screen.
        */}
        {chosen ? (
          <div className="chosen-card">
            <span className="avatar" aria-hidden="true">
              {initials(chosen)}
            </span>
            <span className="chosen-who">
              <span className="chosen-name">{chosen.name}</span>
              <span className="chosen-meta">
                {[
                  groupNameFor(chosen) ? `Your small group: ${groupNameFor(chosen)}` : null,
                  here.has(chosen.id)
                    ? 'already checked in tonight'
                    : lastSeen(sessions, chosen.id)
                      ? `last here ${lastSeen(sessions, chosen.id)}`
                      : 'first time here',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            <button
              type="button"
              className="btn btn-quiet"
              /**
               * Everything, not just the name.
               *
               * Clearing only the name left whatever had been typed or
               * pre-filled sitting in state — so tapping "Change" against one
               * person, backing out, and then adding a new person wrote the
               * FIRST person's phone and email onto the new record. Caught in
               * testing: a new arrival was created carrying somebody else's
               * contact details.
               */
              onClick={clearForm}
            >
              Not me
            </button>
          </div>
        ) : null}

        {/*
          The whole of what a known person is asked: one line and a small
          button. Tapping it is the only thing that puts a box on the screen,
          so the ordinary path stays tap-your-name, tap-Check-in.
        */}
        {chosen && prompt?.show && !editing ? (
          <p className="contact-offer">
            <span>{prompt.message}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                /**
                 * Changing means editing what is there, which cannot be done
                 * blind — so the current values are put in the boxes. That is a
                 * deliberate tap by the person themselves, not something shown
                 * to whoever happens to be standing at the tablet.
                 */
                if (!prompt.missing) {
                  setContact(chosen.email)
                  setPhone(chosen.phone)
                }
                setEditing(true)
              }}
            >
              {prompt.action}
            </button>
          </p>
        ) : null}

        <div className="name-fields">
          <div className="field">
            <label htmlFor="first-name">First name</label>
            <input
              id="first-name"
              name="first-name"
              className="name-input"
              type="text"
              autoComplete="off"
              autoCapitalize="words"
              value={firstNameInput}
              onChange={(e) => {
                setFirstNameInput(e.target.value)
                setChosen(null)
              }}
              onBlur={(e) => setFirstNameInput(titleCaseName(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="last-name">Last name</label>
            <input
              id="last-name"
              name="last-name"
              className="name-input"
              type="text"
              autoComplete="off"
              autoCapitalize="words"
              value={lastNameInput}
              onChange={(e) => {
                setLastNameInput(e.target.value)
                setChosen(null)
              }}
              onBlur={(e) => setLastNameInput(titleCaseName(e.target.value))}
            />
          </div>
        </div>

        {showFirstTimeHint ? (
          <p className="first-time-hint">
            First time here? Tap Check in and we&rsquo;ll add you.
          </p>
        ) : null}

        {showEmailField ? (
          <div className="field">
            <label htmlFor="email">
              {chosen ? 'Email — we don’t have one for you' : 'Email'}
            </label>
            <input
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="off"
              placeholder="Optional"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
            />
          </div>
        ) : null}

        {showPhoneField ? (
          <div className="field">
            <label htmlFor="phone">
              {chosen ? 'Phone — we don’t have one for you' : 'Phone'}
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="Optional"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        ) : null}

        {settings.askPrayer ? (
          <div className="field">
            <label htmlFor="prayer">Anything we can pray about?</label>
            <textarea
              id="prayer"
              name="prayer"
              ref={prayerRef}
              placeholder="Optional — a leader will pray for this."
              value={prayer}
              onChange={(e) => setPrayer(e.target.value)}
            />
          </div>
        ) : null}

        {/* A brand-new person needs both names; a returning one is matched on
            whatever they typed, so a first name alone is enough. */}
        <button
          type="submit"
          className="primary"
          disabled={!ready || !typedName || (looksNew && !lastNameInput.trim())}
        >
          Check in
        </button>
        {looksNew && !lastNameInput.trim() ? (
          <p className="need-last-name">Add your last name so we know who you are.</p>
        ) : null}
      </form>

      <footer className="checkin-footer">
        <span className="count">
          <strong>{countTonight}</strong> {countTonight === 1 ? 'person' : 'people'} here tonight
        </span>
        <span className={'save-dot' + (saveStatus === 'error' ? ' save-dot-bad' : '')}>
          <span aria-live="polite">
            {!ready ? 'Loading' : saveStatus === 'error' ? 'Not saved' : 'Saved'}
          </span>
        </span>
        <span className="count">v{__APP_VERSION__}</span>
        <Link to="/signin" className="leader-link">
          Sign in
        </Link>
        <Link to="/leaders" className="leader-link">
          Leader sign-in
        </Link>
      </footer>
    </div>
  )
}

function Confirmation({
  done,
  saveStatus,
  onAgain,
}: {
  done: Done
  saveStatus: SaveStatus
  onAgain: () => void
}) {
  const who = firstName(done.person)

  /**
   * A tick that appears whether or not the record was saved is worse than no
   * tick at all: the person walks away, and nobody finds out until the report
   * is wrong weeks later. If the write failed, say so and keep them here.
   */
  if (saveStatus === 'error') {
    return (
      <div className="confirm confirm-failed">
        <div className="confirm-mark confirm-mark-bad" aria-hidden="true">
          <svg
            width="36"
            height="36"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 8v5M12 17h.01" />
            <circle cx="12" cy="12" r="9" />
          </svg>
        </div>
        <h1>Not saved</h1>
        <p className="detail" role="alert">
          {who}, your check-in could not be saved. Please try again, or ask a leader.
        </p>
        <button type="button" className="btn btn-brand" onClick={onAgain}>
          Try again
        </button>
      </div>
    )
  }

  return (
    <div className="confirm">
      <div className="confirm-mark" aria-hidden="true">
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </div>
      <h1>{done.firstTimer ? `Welcome, ${who}!` : `You're in, ${who}`}</h1>
      <p className="detail">
        {done.firstTimer
          ? `Your first gathering · ${longDate(done.date)}`
          : `Gathering #${done.visitNumber} for you · ${longDate(done.date)}`}
      </p>
      {/*
        The one thing a person actually needs from this screen after their name:
        which room to walk to — and, for their own group, a nudge to remember
        it, because it is the same group every week.
      */}
      {done.announcement ? (
        <div className="confirm-group">
          <span className="confirm-group-label">
            {done.announcement.kind === 'tonight' ? 'Tonight you are with' : 'Your small group'}
          </span>
          <span className="confirm-group-name">{done.announcement.name}</span>
          <span className="confirm-group-hint">
            {done.announcement.kind === 'standing'
              ? 'Remember your group — it’s the same one every week.'
              : done.announcement.kind === 'new'
                ? 'This is your group from now on. Please remember it for next week.'
                : `${done.announcement.usual} isn’t meeting tonight. You’re back in ${done.announcement.usual} next week.`}
          </span>
        </div>
      ) : null}
      {done.prayerCaptured ? (
        <p className="prayer-noted">We&rsquo;ve passed your prayer request to a leader.</p>
      ) : null}
      <button type="button" className="primary" onClick={onAgain}>
        Check in someone else
      </button>
    </div>
  )
}
