import { useEffect, useState } from 'react'
import { useRouter } from '../../router'
import { useStore } from '../../store/StoreProvider'
import { useAuth } from '../../store/AuthProvider'
import { followupQueue } from '../../store/derive'
import { todayISO } from '../../lib/dates'
import { TonightTab } from './Tonight'
import { FollowupTab } from './Followup'
import { PrayerTab } from './Prayer'
import { ReportsTab } from './Reports'
import { SetupTab } from './Setup'
import { ProfilePanel } from './ProfilePanel'
import { SyncBanner } from './SyncBanner'
import { Toast, useToast } from '../../components/Toast'
import './app.css'

export type TabKey = 'tonight' | 'followup' | 'prayer' | 'reports' | 'setup'

const TABS: Array<{ key: TabKey; label: string; icon: JSX.Element }> = [
  { key: 'tonight', label: 'Roster', icon: <IconPeople /> },
  { key: 'followup', label: 'Follow-up', icon: <IconFollowup /> },
  { key: 'prayer', label: 'Prayer', icon: <IconPrayer /> },
  { key: 'reports', label: 'Reports', icon: <IconReports /> },
  { key: 'setup', label: 'Setup', icon: <IconSetup /> },
]

function tabFromPath(path: string): TabKey {
  const rest = path.replace(/^\/app\/?/, '')
  const found = TABS.find((t) => t.key === rest)
  return found?.key ?? 'tonight'
}

export function LeaderAppScreen() {
  const { path, navigate } = useRouter()
  const { state } = useStore()
  const { leaderId, signOut } = useAuth()
  const tab = tabFromPath(path)
  const today = todayISO()

  const [profileId, setProfileId] = useState<string | null>(null)
  const { toast, show, dismiss } = useToast()

  // Anyone who is not signed in goes back to the gate, unless there are no
  // leader accounts at all, in which case Setup has to stay reachable.
  const gated = state.leaders.length > 0 && !leaderId
  useEffect(() => {
    if (gated) navigate('/leaders')
  }, [gated, navigate])
  if (gated) return null

  const queue = followupQueue(state.people, state.sessions, today)
  const openPrayers = state.prayers.filter((p) => p.status === 'open').length

  const profile = profileId ? (state.people.find((p) => p.id === profileId) ?? null) : null

  return (
    <div className="leader-app">
      <header className="app-bar">
        <h1>{state.settings.group}</h1>
        <nav className="tab-bar tab-bar-top" aria-label="Sections">
          {TABS.map((t) => (
            <TabButton
              key={t.key}
              tab={t}
              current={tab}
              dot={
                (t.key === 'followup' && queue.length > 0) ||
                (t.key === 'prayer' && openPrayers > 0)
              }
              onSelect={() => navigate('/app/' + t.key)}
            />
          ))}
        </nav>
        {leaderId ? (
          <button type="button" className="sign-out" onClick={signOut}>
            Sign out
          </button>
        ) : null}
      </header>

      <main className="app-body">
        <SyncBanner />
        {tab === 'tonight' ? <TonightTab onOpenProfile={setProfileId} /> : null}
        {tab === 'followup' ? <FollowupTab onOpenProfile={setProfileId} /> : null}
        {tab === 'prayer' ? <PrayerTab onOpenProfile={setProfileId} /> : null}
        {tab === 'reports' ? <ReportsTab /> : null}
        {tab === 'setup' ? <SetupTab /> : null}
      </main>

      <nav className="tab-bar tab-bar-bottom" aria-label="Sections">
        {TABS.map((t) => (
          <TabButton
            key={t.key}
            tab={t}
            current={tab}
            dot={
              (t.key === 'followup' && queue.length > 0) || (t.key === 'prayer' && openPrayers > 0)
            }
            onSelect={() => navigate('/app/' + t.key)}
          />
        ))}
      </nav>

      {profile ? (
        <ProfilePanel
          person={profile}
          onClose={() => setProfileId(null)}
          onMerged={show}
        />
      ) : null}

      <Toast toast={toast} onDismiss={dismiss} />
    </div>
  )
}

function TabButton({
  tab,
  current,
  dot,
  onSelect,
}: {
  tab: { key: TabKey; label: string; icon: JSX.Element }
  current: TabKey
  dot: boolean
  onSelect: () => void
}) {
  const selected = tab.key === current
  return (
    <button
      type="button"
      className={'tab' + (selected ? ' tab-on' : '')}
      aria-current={selected ? 'page' : undefined}
      onClick={onSelect}
    >
      <span className="tab-icon" aria-hidden="true">
        {tab.icon}
        {dot ? <span className="tab-dot" /> : null}
      </span>
      <span className="tab-label">{tab.label}</span>
      {dot ? <span className="visually-hidden">has open items</span> : null}
    </button>
  )
}

/* Icons are inline so nothing is fetched and both themes inherit currentColor. */
function svg(children: JSX.Element) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

function IconPeople() {
  return svg(
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M18 20a6 6 0 0 0-3-5" />
    </>,
  )
}
function IconFollowup() {
  return svg(
    <>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </>,
  )
}
function IconPrayer() {
  return svg(
    <>
      <path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z" />
    </>,
  )
}
function IconReports() {
  return svg(
    <>
      <path d="M3 3v18h18" />
      <path d="M7 15l4-5 3 3 5-7" />
    </>,
  )
}
function IconSetup() {
  return svg(
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" />
    </>,
  )
}
