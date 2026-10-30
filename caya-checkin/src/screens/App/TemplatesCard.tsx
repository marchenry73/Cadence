import { useStore } from '../../store/StoreProvider'
import { DEFAULT_TEMPLATES } from '../../store/types'
import { newId } from '../../lib/id'

/**
 * Editing the follow-up wording. Saves on blur like everything else, because a
 * leader rewording a message on a tablet should not have to hunt for a button.
 */
export function TemplatesCard({ onToast }: { onToast: (message: string) => void }) {
  const { state, dispatch } = useStore()
  const templates = state.settings.templates

  function update(id: string, patch: { label?: string; body?: string }): void {
    dispatch({
      type: 'setSettings',
      settings: {
        templates: templates.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      },
    })
  }

  return (
    <section className="section">
      <h2>Follow-up messages</h2>
      <div className="card">
        <p>
          These fill in automatically when you tap Text or Email on a follow-up card. Use{' '}
          <code>{'{first}'}</code> for their name, <code>{'{n}'}</code> for how many gatherings
          they have missed, <code>{'{last}'}</code> for when they were last here, and{' '}
          <code>{'{group}'}</code> for the group name.
        </p>

        {templates.map((template) => (
          <div key={template.id} style={{ marginBottom: 'var(--space-4)' }}>
            <div className="field">
              <label htmlFor={`label-${template.id}`}>Name of this message</label>
              <input
                id={`label-${template.id}`}
                defaultValue={template.label}
                onBlur={(e) => update(template.id, { label: e.target.value.trim() })}
              />
            </div>
            <div className="field">
              <label htmlFor={`body-${template.id}`}>What it says</label>
              <textarea
                id={`body-${template.id}`}
                defaultValue={template.body}
                onBlur={(e) => update(template.id, { body: e.target.value })}
              />
            </div>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                if (!window.confirm(`Remove the “${template.label}” message?`)) return
                dispatch({
                  type: 'setSettings',
                  settings: { templates: templates.filter((t) => t.id !== template.id) },
                })
                onToast(`“${template.label}” removed`)
              }}
            >
              Remove this message
            </button>
          </div>
        ))}

        <div className="card-actions">
          <button
            type="button"
            className="btn btn-brand"
            onClick={() =>
              dispatch({
                type: 'setSettings',
                settings: {
                  templates: [
                    ...templates,
                    { id: newId(), label: 'New message', body: 'Hi {first}, ' },
                  ],
                },
              })
            }
          >
            Add a message
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (!window.confirm('Put the three original messages back? Your edits are lost.')) {
                return
              }
              dispatch({ type: 'setSettings', settings: { templates: DEFAULT_TEMPLATES } })
              onToast('Messages reset')
            }}
          >
            Reset to the originals
          </button>
        </div>
      </div>
    </section>
  )
}
