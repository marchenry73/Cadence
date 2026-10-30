import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The promise this app makes to the ministry is that nothing about a person
 * leaves the tablet. That promise is kept by three files, not by good
 * intentions, and every one of them is one careless edit away from being
 * undone silently.
 *
 * This test exists because the AndroidManifest claimed for weeks that a test
 * like it was already guarding these settings. It was not. A comment asserting
 * a guarantee is not a guarantee.
 *
 * Every assertion here is written to FAIL LOUDLY if the protection is removed,
 * rather than to pass when it happens to be present.
 */

const root = resolve(__dirname, '../..')
const SYNC_HOST = 'https://eznsmotrmzeryduwkuuf.supabase.co'
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8')

describe('the app cannot quietly start talking to the network', () => {
  const html = read('index.html')

  it('sets a Content-Security-Policy at all', () => {
    expect(html).toContain('Content-Security-Policy')
  })

  it('restricts connect-src, which is what actually blocks fetch and sockets', () => {
    const match = /connect-src ([^;"]+)/.exec(html)
    expect(match, 'connect-src is missing from the CSP entirely').not.toBeNull()

    const sources = (match?.[1] ?? '').trim().split(/\s+/)
    expect(sources).toContain("'self'")

    // A wildcard would let any host through while still looking like a policy.
    expect(sources).not.toContain('*')
    expect(sources).not.toContain('http:')
    expect(sources).not.toContain('https:')

    /**
     * Any host beyond 'self' is a deliberate decision that belongs in review.
     *
     * Exactly one is allowed: the online copy that lets a second device (the
     * iPad) share the data, added 2026-09-21 at March's request, which
     * reversed the original "nothing leaves the tablet" rule. It holds only
     * this ministry's rows, behind row-level security, and prayer requests
     * arrive there already encrypted. Anything else appearing here is a
     * change someone has to look at.
     */
    const allowedBeyondSelf = sources.filter((s) => s !== "'self'")
    expect(
      allowedBeyondSelf,
      `CSP connect-src allows hosts beyond the sharing server: ${allowedBeyondSelf.join(', ')}. ` +
        'If that is intended, add the host to this test with a note saying why.',
    ).toEqual([SYNC_HOST])
  })

  it('allows the same addresses in the hosted header as in the page', () => {
    /**
     * A browser enforces the header AND the meta tag. The header in
     * netlify.toml still said connect-src 'self' after sharing was added, which
     * would have blocked sharing on every iPhone and iPad with no visible error.
     */
    const toml = read('netlify.toml')
    const header = /connect-src ([^;"]+)/.exec(toml)?.[1]?.trim().split(/\s+/) ?? []
    const meta = /connect-src ([^;"]+)/.exec(html)?.[1]?.trim().split(/\s+/) ?? []
    expect(header.length).toBeGreaterThan(0)
    expect(header).toEqual(meta)
  })

  it('forbids form submission and framing', () => {
    expect(html).toContain("form-action 'none'")
    expect(html).toContain("frame-ancestors 'none'")
  })
})

describe('the sharing server is the only address, and only one file can reach it', () => {
  it('points the app at the same address the page allows', () => {
    // If these drift, either sharing silently fails or the page allows a host
    // nothing uses — both of which should be noticed here, not in the field.
    expect(read('src/sync/config.ts')).toContain(`SYNC_URL = '${SYNC_HOST}'`)
  })

  it('ships only the publishable key, never a secret one', () => {
    const config = read('src/sync/config.ts')
    expect(config).toMatch(/SYNC_KEY = 'sb_publishable_/)
    expect(config).not.toMatch(/sb_secret_|service_role/)
  })

  it('lets exactly one file off the network ban', () => {
    const eslint = read('.eslintrc.cjs')
    const exempted = [
      ...eslint.matchAll(/files: \[([^\]]*)\],\s*rules: \{ 'no-restricted-globals': 'off' \}/g),
    ]
      .flatMap((m) => [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((f) => f[1]))
    expect(exempted).toEqual(['src/sync/api.ts'])
  })
})

describe('lint still bans the network APIs', () => {
  const eslint = read('.eslintrc.cjs')

  it('bans fetch', () => {
    expect(eslint).toMatch(/no-restricted-globals/)
    expect(eslint).toMatch(/name:\s*'fetch'/)
  })

  it('bans XMLHttpRequest and WebSocket', () => {
    expect(eslint).toContain('XMLHttpRequest')
    expect(eslint).toContain('WebSocket')
  })
})

describe('Android is not backing the database up behind our backs', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml')

  it('disables Android Auto Backup', () => {
    /**
     * The Capacitor template ships allowBackup="true", which uploads the whole
     * IndexedDB — phone numbers, leader notes, prayer requests — to whichever
     * Google account owns the tablet, with no sign-in and no code.
     */
    expect(manifest).toContain('android:allowBackup="false"')
    expect(manifest).not.toContain('android:allowBackup="true"')
  })

  it('refuses cloud backup and device transfer on Android 12 and newer', () => {
    expect(manifest).toContain('android:dataExtractionRules=')
    const rules = read('android/app/src/main/res/xml/data_extraction_rules.xml')
    expect(rules).toContain('<cloud-backup>')
    expect(rules).toContain('<device-transfer>')
    // An empty rules file means "back everything up", so the excludes matter.
    expect(rules).toContain('<exclude domain="root" />')
    expect(rules).toContain('<exclude domain="database" />')
    expect(rules).not.toContain('<include')
  })

  it('requests no permission beyond the two the backup feature needs', () => {
    const requested = [...manifest.matchAll(/uses-permission android:name="([^"]+)"/g)].map(
      (m) => m[1],
    )
    expect(requested.sort()).toEqual([
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.INTERNET',
    ])
  })

  /**
   * The source manifest is not what ships.
   *
   * A Capacitor plugin brings its own manifest, and Gradle merges the two — so
   * an unused Google auth plugin silently added USE_CREDENTIALS to the built
   * APK while the file above still listed two permissions and this suite still
   * passed. Checking only the source asks the wrong artifact.
   *
   * The merged manifest only exists after a build, so this skips rather than
   * fails on a clean checkout: a test that fails for everyone who has not run
   * Gradle gets deleted, and then nothing guards this at all.
   */
  it('ships no extra permission merged in from a plugin', () => {
    // AGP has moved this path between versions, so look rather than assume.
    const candidates = [
      'android/app/build/intermediates/merged_manifests/debug/AndroidManifest.xml',
      'android/app/build/intermediates/merged_manifests/debug/processDebugMainManifest/AndroidManifest.xml',
    ]
    let text: string | null = null
    for (const candidate of candidates) {
      try {
        text = readFileSync(resolve(root, candidate), 'utf8')
        break
      } catch {
        continue
      }
    }
    // No build output yet on a clean checkout. Gradle produces it.
    if (text === null) return

    const requested = [...text.matchAll(/uses-permission android:name="([^"]+)"/g)].map(
      (m) => m[1] ?? '',
    )
    const unexpected = requested.filter(
      (p) =>
        p !== 'android.permission.INTERNET' &&
        p !== 'android.permission.ACCESS_NETWORK_STATE' &&
        // Capacitor's own runtime broadcast guard, not a capability.
        !p.endsWith('DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'),
    )
    expect(
      unexpected,
      `The built APK requests permissions the source manifest never asked for: ${unexpected.join(', ')}. A plugin merged them in.`,
    ).toEqual([])
  })
})
