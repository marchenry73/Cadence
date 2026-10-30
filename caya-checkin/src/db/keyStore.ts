import { db } from './schema'
import type { KeyBundle } from '../lib/crypto/secretbox'

/**
 * The key bundle lives outside the reducer state, because it is not application
 * data: it is never exported in a CSV, never edited, and only ever written once
 * when the passphrase is set.
 *
 * It DOES belong in the JSON backup, and for a long time this comment claimed it
 * already did while backupJson never looked at it — so a restored device could
 * not read its own prayer requests, and nothing said why. csvOut.backupJson now
 * takes the bundle, and db/restore reads it back.
 */

export async function loadKeyBundle(): Promise<KeyBundle | null> {
  const row = await db.meta.get('keys')
  const value = row?.value
  if (!value || typeof value !== 'object') return null
  const bundle = value as Partial<KeyBundle>
  if (
    typeof bundle.publicKey !== 'string' ||
    typeof bundle.wrappedPrivateKey !== 'string' ||
    typeof bundle.wrapIv !== 'string' ||
    typeof bundle.salt !== 'string'
  ) {
    return null
  }
  return bundle as KeyBundle
}

export async function saveKeyBundle(bundle: KeyBundle): Promise<void> {
  await db.meta.put({ key: 'keys', value: bundle })
}
