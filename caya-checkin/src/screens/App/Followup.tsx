import { useMemo, useState } from 'react'
import { useStore } from '../../store/StoreProvider'
import { useAuth } from '../../store/AuthProvider'
import { followupQueue, lastSeen, missedRun } from '../../store/derive'
import type { QueueEntry, QueueReason, QueueSection } from '../../store/derive'
import { todayISO } from '../../lib/dates'
import { fillTemplate, mailtoLink, smsLink } from '../../lib/messages'
import { Toast, useToast } from '../../components/Toast'
import { MissedCard } from './MissedCard'
import { CONTACT_OUTCOMES } from '../../store/types'
import type { ContactOutcome, MessageTemplate } from '../../store/types'

const SECTIONS: QueueSection[] = ['Reach out first', 'Checking in', 'Birthdays this week']

/**
 * Which message opens first, keyed on the rule that put them in the queue rather
 * than the section. "Reach out first" holds both brand-new people and ones who
 * have been gone for months, and offering a welcome to someone who has missed
 * nine weeks reads as though nobody noticed they left.
 */
const SUGGESTED: Record<QueueReason, string> = {
  'first-visit': 'welcome',
  'visited-once': 'welcome',
  'stopped-coming': 'missed',
  'missing-recently': 'missed',
  'attendance-dropped': 'missed',
  birthday: 'birthday',
}

export function FollowupTab({ onOpenProfile }: { onOpenProfile: (id: string) => void }) {
  const { state, dispatch, commitNow } = useStore()
  const { leaderId } = useAuth()
  const { toast, show, dismiss } = useToast()
  const today = todayISO()

  const queue = useMemo(
    () => followupQueue(state.people, state.sessions, today),
    [state.people, state.sessions, today],
  )

  const grouped = SECTIONS.map((section) => ({
    section,
    entries: queue.filter((e) => e.section === section),
  })).filter((g) => g.entries.length > 0)

  function log(entry: QueueEntry, outcome: ContactOutcome, note: string): void {
    commitNow()
    dispatch({
      type: 'logFollowup',
      personId: entry.person.id,
      entry: { at: Date.now(), note, by: leaderId ?? '', outcome },
    })
    const label = CONTACT_OUTCOMES.find((o) => o.value === outcome)?.label ?? 'Logged'
    show(`${label} — logged for ${entry.person.name}`)
  }

  /**
   * Silence someone for a fortnight. A leader who has just spoken to a person
   * does not want them back at the top of the list next Wednesday, and without
   * this the only way to clear the queue is to stop reading it.
   */
  function snooze(entry: QueueEntry): void {
    const until = new Date(`${today}T00:00:00`)
    until.setDate(until.getDate() + 14)
    const iso = `${until.getFullYear()}-${String(until.getMonth() + 1).padStart(2, '0')}-${String(until.getDate()).padStart(2, '0')}`
    commitNow()
    dispatch({ type: 'updatePerson', id: entry.person.id, patch: { snoozedUntil: iso } })
    show(`${entry.person.name} hidden from this list until ${iso}`, () => {
      commitNow()
      dispatch({
        type: 'updatePerson',
        id: entry.person.id,
        patch: { snoozedUntil: entry.person.snoozedUntil },
      })
    })
  }

  if (queue.length === 0) {
    return (
      <>
        <MissedCard onOpenProfile={onOpenProfile} onToast={show} />
        <div className="empty">
          <h3>Nobody needs chasing</h3>
          <p>
            New people, anyone drifting or missing, and birthdays in the next week appear here. It
            is empty because everyone is accounted for.
          </p>
        </div>
      </>
    )
  }

  return (
    <>
      <MissedCard onOpenProfile={onOpenProfile} onToast={show} />
      {grouped.map((group) => (
        <section className="section" key={group.section}>
          <h2>{group.section}</h2>
          {group.entries.map((entry) => (
            <FollowupCard
              key={`${entry.person.id}-${entry.priority}`}
              entry={entry}
              templates={state.settings.templates}
              suggested={SUGGESTED[entry.kind]}
              groupName={state.settings.group}
              missed={missedRun(state.sessions, entry.person)}
              last={lastSeen(state.sessions, entry.person.id)}
              onLog={(outcome, note) => log(entry, outcome, note)}
              onSnooze={() => snooze(entry)}
              onProfile={() => onOpenProfile(entry.person.id)}
            />
          ))}
        </section>
      ))}
      <Toast toast={toast} onDismiss={dismiss} />
    </>
  )
}

function FollowupCard({
  entry,
  templates,
  suggested,
  groupName,
  missed,
  last,
  onLog,
  onSnooze,
  onProfile,
}: {
  entry: QueueEntry
  templates: MessageTemplate[]
  suggested: string
  groupName: string
  missed: number
  last: string | null
  onLog: (outcome: ContactOutcome, note: string) => void
  onSnooze: () => void
  onProfile: () => void
}) {
  const person = entry.person
  const initial = templates.find((t) => t.id === suggested) ?? templates[0]
  const [templateId, setTemplateId] = useState(initial?.id ?? '')
  const [logging, setLogging] = useState(false)
  const [outcome, setOutcome] = useState<ContactOutcome>('reached')
  const [note, setNote] = useState('')

  const chosen = templates.find((t) => t.id === templateId) ?? initial
  const message = chosen
    ? fillTemplate(chosen.body, { person, missed, last, group: groupName })
    : ''

  return (
    <div className="card">
      <h3>{person.name}</h3>
      <p>{entry.reason}</p>

      {templates.length > 0 && (person.phone || person.email) ? (
        <>
          <div className="field">
            <label htmlFor={`tpl-${person.id}-${entry.priority}`}>Message</label>
            <select
              id={`tpl-${person.id}-${entry.priority}`}
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <p className="message-preview">{message}</p>
        </>
      ) : null}

      <div className="card-actions">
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
          <a className="btn" href={mailtoLink(person.email, groupName, message)}>
            Email
          </a>
        ) : null}
        <button type="button" className="btn" onClick={() => setLogging((v) => !v)}>
          {logging ? 'Cancel' : 'Log follow-up'}
        </button>
        <button type="button" className="btn" onClick={onSnooze} title="Hide for two weeks">
          Snooze
        </button>
        <button type="button" className="btn" onClick={onProfile}>
          Profile
        </button>
      </div>

      {/*
        Recording what happened, not just that something did. The next leader to
        open this list needs to know somebody already rang and got no answer,
        rather than ringing again.
      */}
      {logging ? (
        <div className="card" style={{ marginTop: 'var(--space-3)' }}>
          <div className="field">
            <label htmlFor={`out-${person.id}-${entry.kind}`}>What happened?</label>
            <select
              id={`out-${person.id}-${entry.kind}`}
              value={outcome}
              onChange={(e) => setOutcome(e.target.value as ContactOutcome)}
            >
              {CONTACT_OUTCOMES.filter((o) => o.value !== '').map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`note-${person.id}-${entry.kind}`}>Anything to add?</label>
            <input
              id={`note-${person.id}-${entry.kind}`}
              value={note}
              placeholder="Optional"
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <div className="card-actions">
            <button
              type="button"
              className="btn btn-brand"
              onClick={() => {
                onLog(outcome, note.trim())
                setLogging(false)
                setNote('')
              }}
            >
              Save
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
