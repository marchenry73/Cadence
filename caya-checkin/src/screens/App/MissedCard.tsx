import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { useAuth } from '../../store/AuthProvider'
import { missedAtLeast } from '../../store/derive'
import { eligibleSessions } from '../../lib/meeting'
import { fillTemplate, mailtoLink, smsLink, templateById } from '../../lib/messages'
import { LANGUAGE_LABELS } from '../../lib/smallGroups'
import { everyoneSmsLink, phoneList } from '../../lib/reachAll'
import type { MissedEntry } from '../../store/derive'

/**
 * "Who has missed the last two?" — asked out loud, answered on screen, with the
 * phone numbers to do something about it.
 *
 * The follow-up queue above decides for a leader who is worth chasing, using
 * rules it does not let anybody change. This is the other half: the leader
 * picks the number, and gets everybody at or past it with their details in one
 * place, rather than opening twenty profiles one at a time.
 *
 * Counted in GATHERINGS, not days, everywhere in this app. A fortnight is not a
 * measure of drifting when somebody comes fortnightly, and only a run of missed
 * Wednesdays means the same thing for everybody.
 */
export function MissedCard({
  onOpenProfile,
  onToast,
}: {
  onOpenProfile: (id: string) => void
  onToast?: (message: string) => void
}) {
  const { state, dispatch, commitNow } = useStore()
  const { leaderId } = useAuth()
  const [atLeast, setAtLeast] = useState(2)
  const [includeNeverCame, setIncludeNeverCame] = useState(false)
  const [includeLeaders, setIncludeLeaders] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  /**
   * Only real gatherings count. A stray check-in on a Thursday is not a night
   * anybody missed, and counting it would push the whole roster up a notch.
   */
  const gatherings = useMemo(
    () => eligibleSessions(state.sessions, state.settings),
    [state.sessions, state.settings],
  )

  const list = useMemo(
    () => missedAtLeast(state.people, gatherings, atLeast, { includeNeverCame, includeLeaders }),
    [state.people, gatherings, atLeast, includeNeverCame, includeLeaders],
  )

  const groupName = (id: string): string =>
    state.settings.groups.find((g) => g.id === id)?.name ?? ''

  const template = templateById(state.settings.templates, 'missed')

  /**
   * Record that somebody was contacted.
   *
   * Without this the card was a read-only list: a leader texted eight people on
   * Wednesday night and all eight appeared again next week looking untouched,
   * with "Last contacted" still blank — so the only way to keep track was to
   * remember, and the second leader to open the list had no way of knowing the
   * first had already been round them. The queue above has always logged this;
   * the card simply never called it.
   */
  function markContacted(entry: MissedEntry): void {
    commitNow()
    dispatch({
      type: 'logFollowup',
      personId: entry.person.id,
      entry: { at: Date.now(), note: `Reached out — had missed ${entry.missed}`, by: leaderId ?? '', outcome: 'texted' },
    })
    onToast?.(`Logged for ${entry.person.name}`)
  }

  /** Everyone on the list who has a number, in one message. */
  const reachable = list.map((e) => e.person).filter((p) => p.phone.trim())
  const everyoneMessage = template
    ? fillTemplate(template.body, {
        // Deliberately impersonal: one message going to a dozen people cannot
        // open with somebody's first name.
        person: { ...(list[0]?.person ?? ({} as never)), name: '', preferred: '' },
        missed: atLeast,
        last: '',
        group: state.settings.group,
      })
    : ''

  return (
    <section className="section section-wide">
      <h2>Who has missed a gathering</h2>

      <div className="card">
        <div className="field">
          <label htmlFor="missed-at-least">Missed at least this many gatherings in a row</label>
          <select
            id="missed-at-least"
            value={String(atLeast)}
            onChange={(e) => setAtLeast(Number(e.target.value))}
          >
            <option value="1">1 — missed the last one</option>
            <option value="2">2 — missed the last two</option>
            <option value="3">3</option>
            <option value="4">4</option>
            <option value="6">6</option>
            <option value="8">8 or more</option>
          </select>
        </div>

        <label className="check-row">
          <input
            type="checkbox"
            checked={includeNeverCame}
            onChange={(e) => setIncludeNeverCame(e.target.checked)}
          />{' '}
          Also show people who have never come
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={includeLeaders}
            onChange={(e) => setIncludeLeaders(e.target.checked)}
          />{' '}
          Also show ministry leaders
        </label>

        <p className="tile-sub">
          {list.length === 0
            ? 'Nobody has missed that many in a row.'
            : `${list.length} ${list.length === 1 ? 'person' : 'people'}, longest absence first. Counted in gatherings, so somebody who comes fortnightly is not listed for the week they always miss.`}
        </p>

        {reachable.length > 1 ? (
          <div className="card-actions" style={{ flexWrap: 'wrap' }}>
            <a className="btn btn-brand" href={everyoneSmsLink(reachable, everyoneMessage)}>
              Text all {reachable.length}
            </a>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(phoneList(reachable).join(', '))
                  .then(() => onToast?.(`${reachable.length} numbers copied`))
                  .catch(() => onToast?.('Could not copy on this device'))
              }}
            >
              Copy numbers
            </button>
            {reachable.length < list.length ? (
              <span className="tile-sub">
                {list.length - reachable.length} of them{' '}
                {list.length - reachable.length === 1 ? 'has' : 'have'} no phone number on file.
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {list.map(({ person, missed, last, rate, neverCame }) => {
        const message = template
          ? fillTemplate(template.body, {
              person,
              missed,
              last: last ?? '',
              group: state.settings.group,
            })
          : ''
        const showing = open === person.id
        return (
          <div className="card" key={person.id} style={{ marginTop: 'var(--space-2)' }}>
            <div className="row-between">
              <h3>{person.name}</h3>
              <span className={'pill ' + (missed >= 4 ? 'status-gone' : 'status-drifting')}>
                {neverCame ? 'never came' : `missed ${missed}`}
              </span>
            </div>

            <div className="table-wrap">
              <table>
                <tbody>
                  <tr>
                    <td>Last here</td>
                    <td>{last ?? 'never'}</td>
                  </tr>
                  <tr>
                    <td>Recently</td>
                    <td>
                      {rate.of === 0 ? '—' : `${rate.attended} of the last ${rate.of} gatherings`}
                    </td>
                  </tr>
                  <tr>
                    <td>Phone</td>
                    <td>{person.phone || 'none on file'}</td>
                  </tr>
                  <tr>
                    <td>Email</td>
                    <td>{person.email || 'none on file'}</td>
                  </tr>
                  {groupName(person.groupId) ? (
                    <tr>
                      <td>Small group</td>
                      <td>{groupName(person.groupId)}</td>
                    </tr>
                  ) : null}
                  {person.language ? (
                    <tr>
                      <td>Speaks</td>
                      <td>{LANGUAGE_LABELS[person.language]}</td>
                    </tr>
                  ) : null}
                  {person.birthday ? (
                    <tr>
                      <td>Birthday</td>
                      <td>{person.birthday}</td>
                    </tr>
                  ) : null}
                  {person.school ? (
                    <tr>
                      <td>School or work</td>
                      <td>{person.school}</td>
                    </tr>
                  ) : null}
                  {person.followups.length > 0 ? (
                    <tr>
                      <td>Last contacted</td>
                      <td>{new Date(person.followups[person.followups.length - 1]!.at).toLocaleDateString()}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <div className="card-actions" style={{ flexWrap: 'wrap' }}>
              {person.phone ? (
                <>
                  <a className="btn" href={`tel:${person.phone}`}>
                    Call
                  </a>
                  <a className="btn btn-brand" href={smsLink(person.phone, message)}>
                    Text
                  </a>
                </>
              ) : null}
              {person.email ? (
                <a className="btn" href={mailtoLink(person.email, state.settings.group, message)}>
                  Email
                </a>
              ) : null}
              <button
                type="button"
                className="btn"
                onClick={() => markContacted({ person, missed, last, rate, neverCame })}
              >
                Mark contacted
              </button>
              <button type="button" className="btn" onClick={() => onOpenProfile(person.id)}>
                Open profile
              </button>
              {message ? (
                <button
                  type="button"
                  className="btn btn-quiet"
                  aria-expanded={showing}
                  onClick={() => setOpen(showing ? null : person.id)}
                >
                  {showing ? 'Hide message' : 'See message'}
                </button>
              ) : null}
            </div>

            {showing ? <p className="tile-sub">{message}</p> : null}

            {!person.phone && !person.email ? (
              <p className="tile-sub">
                No way to reach them is on file. Open their profile to add a phone or email.
              </p>
            ) : null}
          </div>
        )
      })}
    </section>
  )
}
