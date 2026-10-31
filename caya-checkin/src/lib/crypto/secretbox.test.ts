import { describe, expect, it } from 'vitest'
import {
  createKeyBundle,
  decryptText,
  encryptText,
  importPublicKey,
  isEncrypted,
  unlockPrivateKey,
} from './secretbox'

/**
 * Sealing prayer requests.
 *
 * Rewritten after the 2026-10-21 disk restore. The shape is a split key, and
 * the reason is the door: the check-in screen has to be able to TAKE a prayer
 * request from somebody while the tablet sits unattended, but must not be able
 * to read back the ones already taken. So the public half lives in the clear
 * and encrypts; the private half is wrapped with the group passphrase and only
 * exists in memory after a leader types it.
 *
 * These are slow — each one derives a key — and that is the point.
 */

const PASSPHRASE = 'the upper room 2026'

describe('the split key', () => {
  it('lets the door encrypt with the public half alone', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const publicKey = await importPublicKey(bundle.publicKey)
    const sealed = await encryptText('Please pray for my mother', publicKey)
    expect(isEncrypted(sealed)).toBe(true)
    expect(sealed).not.toContain('mother')
  })

  it('reads back once a leader unlocks the private half', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const publicKey = await importPublicKey(bundle.publicKey)
    const sealed = await encryptText('Please pray for my mother', publicKey)
    const privateKey = await unlockPrivateKey(bundle, PASSPHRASE)
    expect(await decryptText(sealed, privateKey)).toBe('Please pray for my mother')
  })

  /**
   * A wrong passphrase hands back nothing rather than throwing, and the thing
   * that actually matters is the consequence: with that nothing, the sealed
   * request stays sealed.
   */
  it('refuses a wrong passphrase, and nothing opens with the result', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const sealed = await encryptText('hidden', await importPublicKey(bundle.publicKey))
    const key = await unlockPrivateKey(bundle, 'not the passphrase')
    expect(key).toBeNull()
    expect(await decryptText(sealed, key)).toBe('')
  })

  /**
   * The bundle is what sync uploads and what a backup file contains. If the
   * passphrase could be recovered from it, every prayer request in the online
   * copy would be readable by anyone holding the file.
   */
  it('never stores the passphrase itself', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const asText = JSON.stringify(bundle)
    expect(asText).not.toContain(PASSPHRASE)
    expect(asText).not.toContain('upper room')
  })

  it('gives two groups different keys even from the same passphrase', async () => {
    const a = await createKeyBundle(PASSPHRASE)
    const b = await createKeyBundle(PASSPHRASE)
    expect(a.publicKey).not.toBe(b.publicKey)
    expect(a.salt).not.toBe(b.salt)
  })

  it('cannot open one group’s request with another group’s key', async () => {
    const mine = await createKeyBundle(PASSPHRASE)
    const theirs = await createKeyBundle(PASSPHRASE)
    const sealed = await encryptText('private', await importPublicKey(mine.publicKey))
    const wrongKey = await unlockPrivateKey(theirs, PASSPHRASE)
    expect(await decryptText(sealed, wrongKey)).toBe('')
  })
})

describe('what the ciphertext gives away', () => {
  it('looks different every time, so repeats are not recognisable', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const publicKey = await importPublicKey(bundle.publicKey)
    const a = await encryptText('same words', publicKey)
    const b = await encryptText('same words', publicKey)
    expect(a).not.toBe(b)
  })

  it('handles a long request, beyond what the key could hold on its own', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const publicKey = await importPublicKey(bundle.publicKey)
    const long = 'Please pray. '.repeat(400)
    const sealed = await encryptText(long, publicKey)
    const privateKey = await unlockPrivateKey(bundle, PASSPHRASE)
    expect(await decryptText(sealed, privateKey)).toBe(long)
  })

  it('handles accents and emoji without mangling them', async () => {
    // This roster writes in French, Creole and English.
    const bundle = await createKeyBundle(PASSPHRASE)
    const publicKey = await importPublicKey(bundle.publicKey)
    const text = 'Priez pour ma mère 🙏 — mèsi anpil'
    const sealed = await encryptText(text, publicKey)
    expect(await decryptText(sealed, await unlockPrivateKey(bundle, PASSPHRASE))).toBe(text)
  })
})

describe('reading when it cannot be read', () => {
  it('returns nothing rather than throwing when the key is locked', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const sealed = await encryptText('hidden', await importPublicKey(bundle.publicKey))
    // A screen that throws here shows an error boundary instead of a list.
    expect(await decryptText(sealed, null)).toBe('')
  })

  it('returns nothing for a tampered or truncated record', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const sealed = await encryptText('hidden', await importPublicKey(bundle.publicKey))
    const privateKey = await unlockPrivateKey(bundle, PASSPHRASE)
    expect(await decryptText(sealed.slice(0, sealed.length - 8), privateKey)).toBe('')
  })

  /**
   * Prayer requests written before a passphrase was ever set are stored as
   * plain text, and they have to keep reading as themselves rather than being
   * mistaken for a failed decryption.
   */
  it('passes plain text through untouched', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const privateKey = await unlockPrivateKey(bundle, PASSPHRASE)
    expect(isEncrypted('Please pray for my mother')).toBe(false)
    expect(await decryptText('Please pray for my mother', privateKey)).toBe(
      'Please pray for my mother',
    )
  })
})
