import { useId, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * A titled section that starts closed.
 *
 * Setup had grown into one column you scroll for half a minute, so the thing a
 * leader came for — usually one switch — was buried under everything they did
 * not come for. Each section collapses to a single row, with a summary on the
 * right so the value is readable without opening it.
 *
 * Deliberately a <button> and not a <details>: Android's WebView renders the
 * native disclosure triangle at a size nobody can hit reliably, and the open
 * state is wanted in React anyway.
 */
export function Collapsible({
  title,
  summary,
  children,
  defaultOpen = false,
}: {
  title: string
  /** Shown on the closed row, e.g. "4 groups · 3 circles". */
  summary?: string
  children: ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()

  return (
    <section className="section">
      <button
        type="button"
        className={'disclosure' + (open ? ' is-open' : '')}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="disclosure-title">{title}</span>
        {summary ? <span className="disclosure-summary">{summary}</span> : null}
        <span className="disclosure-caret" aria-hidden="true">
          {open ? '−' : '+'}
        </span>
      </button>
      <div id={panelId} hidden={!open}>
        {children}
      </div>
    </section>
  )
}
