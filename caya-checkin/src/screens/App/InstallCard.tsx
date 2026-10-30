import { useEffect, useState } from 'react'
import { linkQrDataUrl } from '../../lib/qr'
import { useInstallPrompt } from '../../components/UpdateToast'

/**
 * The QR code is drawn by the bundled qrcode package, never an image service:
 * sending the address to a third party would be a network request, and this app
 * does not make any.
 */
export function InstallCard({ onToast }: { onToast: (message: string) => void }) {
  const [dataUrl, setDataUrl] = useState('')
  const { canInstall, install } = useInstallPrompt()
  const url = window.location.origin + '/'

  useEffect(() => {
    void linkQrDataUrl(url).then(setDataUrl, () => setDataUrl(''))
  }, [url])

  const isNative = url.startsWith('https://localhost')

  return (
    <section className="section">
      <h2>Put it on a device</h2>
      <div className="card">
        {isNative ? (
          <p>
            This is the installed Android app, so there is no web address to share. To put it on
            another tablet, copy the APK file across and open it there.
          </p>
        ) : (
          <>
            <p>Scan this to open the check-in screen on another device on this network.</p>
            {dataUrl ? (
              <img
                src={dataUrl}
                alt={`QR code for ${url}`}
                width={240}
                height={240}
                style={{ borderRadius: 'var(--radius)', background: '#fff' }}
              />
            ) : null}
            <p className="tile-sub">{url}</p>
            <div className="card-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void navigator.clipboard.writeText(url).then(
                    () => onToast('Address copied'),
                    () => onToast('Could not copy. The address is shown above.'),
                  )
                }}
              >
                Copy the link
              </button>
              {canInstall ? (
                <button type="button" className="btn btn-brand" onClick={() => void install()}>
                  Install on this device
                </button>
              ) : null}
            </div>
          </>
        )}

        <h3 style={{ marginTop: 'var(--space-4)' }}>Android</h3>
        <p>
          Open the address in Chrome, then use the menu and choose “Install app” or “Add to Home
          screen”.
        </p>

        <h3>iPhone and iPad</h3>
        <p>
          Open the address in Safari, tap the Share button, scroll down and choose “Add to Home
          Screen”. Safari does not offer an install button, so this is the only route.
        </p>

        <div className="warn-banner">
          Each device keeps its own separate records. Installing this on a second phone does not
          share tonight&rsquo;s check-ins with the tablet at the door — moving data between devices
          means exporting a backup and restoring it.
        </div>
      </div>
    </section>
  )
}
