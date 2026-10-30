import { useState } from 'react'

/**
 * Which build this tablet is running, and how to put a newer one on it without
 * a computer.
 *
 * An app cannot update itself from nothing: a new version is a file, and a file
 * has to come from somewhere. There is no server here to fetch one from and the
 * architecture rules one out, so what this screen can honestly offer is the
 * version number, a way to check it against the file you have, and the steps to
 * install one from the tablet's own Downloads folder.
 *
 * The version is stamped in at build time rather than typed here, so it cannot
 * drift from the build it describes — the exact mistake of shipping a 0.4.0
 * build labelled 0.3.0.
 */
const VERSION = __APP_VERSION__
const BUILT_AT = __BUILT_AT__

export function VersionCard() {
  const [showSteps, setShowSteps] = useState(false)

  return (
    <section className="section">
      <h2>App version</h2>
      <div className="card">
        <div className="table-wrap">
          <table>
            <tbody>
              <tr>
                <td>Running</td>
                <td className="num">{VERSION}</td>
              </tr>
              <tr>
                <td>Built</td>
                <td>{new Date(BUILT_AT).toLocaleString()}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="tile-sub" style={{ marginTop: 'var(--space-2)' }}>
          Check this against the version you were told to expect. If they match, the tablet is up
          to date.
        </p>

        <div className="card-actions">
          <button
            type="button"
            className="btn"
            aria-expanded={showSteps}
            onClick={() => setShowSteps((v) => !v)}
          >
            {showSteps ? 'Hide' : 'How do I update this tablet?'}
          </button>
        </div>

        {showSteps ? (
          <div className="card" style={{ marginTop: 'var(--space-3)' }}>
            <p>
              <strong>Your data is never touched by an update.</strong> Installing a newer version
              over this one keeps every person, gathering and prayer request. You do not need to
              uninstall anything, and you should not — uninstalling is the one thing that would
              delete it all.
            </p>

            <p className="section-label" style={{ marginTop: 'var(--space-3)' }}>
              From the tablet, with any internet
            </p>
            <ol className="log-list">
              <li>Take a backup first, from the Backup section above.</li>
              <li>
                Open Google Drive on this tablet and find <code>caya-checkin.apk</code> in
                Professional Documents, Projects, APK Builds.
              </li>
              <li>Tap it to download, then tap the downloaded file to install.</li>
              <li>
                Android will ask whether to allow installing from this app. Allow it once; it is
                asking because the app did not come from the Play Store.
              </li>
              <li>Come back here and check the version above has changed.</li>
            </ol>

            <p className="section-label" style={{ marginTop: 'var(--space-3)' }}>
              With no internet at all
            </p>
            <p>
              There is no way to update without getting the file onto the tablet somehow — over
              wifi, from a phone, or by cable. Nothing about the app stops working in the
              meantime: check-in, the roster, reports and follow-ups all run entirely on this
              tablet and need no connection at any point.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  )
}
