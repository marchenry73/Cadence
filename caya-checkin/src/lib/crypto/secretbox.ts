import { fromBase64, toBase64 } from './pin'

/**
 * Encryption at rest for prayer requests and leader notes.
 *
 * The awkward part of this app is that prayer requests are written on the
 * check-in screen, where nobody is signed in and no passphrase has been typed.
 * A single symmetric key cannot work: the kiosk would have to hold it, which
 * means anyone holding the tablet holds the key.
 *
 * So the keys are split. An RSA-OAEP public key sits in the database in the
 * clear, and the check-in screen uses it to encrypt anything it captures. The
 * matching private key is wrapped with a key derived from the group passphrase,
 * and is only ever unwrapped in memory after a leader signs in and types that
 * passphrase. The kiosk can write, and only a leader can read.
 *
 * Each record uses a fresh AES-256-GCM key for the text itself, wrapped with the
 * RSA key, because RSA cannot encrypt more than a couple of hundred bytes and a
 * prayer request can be a paragraph.
 */

const PBKDF2_ITERATIONS = 210_000
const CIPHER_PREFIX = 'enc.v1:'

export interface KeyBundle {
  /** SPKI public key, base64. Stored in the clear so the kiosk can encrypt. */
  publicKey: string
  /** PKCS8 private key, encrypted with the passphrase-derived key. */
  wrappedPrivateKey: string
  /** IV for the wrapped private key, base64. */
  wrapIv: string
  /** PBKDF2 salt for the passphrase, base64. */
  salt: string
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

async function passphraseKey(passphrase: string, saltB64: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: fromBase64(saltB64),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** Called once, when the group passphrase is first set in Setup. */
export async function createKeyBundle(passphrase: string): Promise<KeyBundle> {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['encrypt', 'decrypt'],
  )

  const spki = await crypto.subtle.exportKey('spki', pair.publicKey)
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey)

  const salt = toBase64(randomBytes(16))
  const iv = randomBytes(12)
  const wrapper = await passphraseKey(passphrase, salt)
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapper, pkcs8)

  return {
    publicKey: toBase64(new Uint8Array(spki)),
    wrappedPrivateKey: toBase64(new Uint8Array(wrapped)),
    wrapIv: toBase64(iv),
    salt: salt,
  }
}

/** Returns the private key if the passphrase is right, or null if it is not. */
export async function unlockPrivateKey(
  bundle: KeyBundle,
  passphrase: string,
): Promise<CryptoKey | null> {
  try {
    const wrapper = await passphraseKey(passphrase, bundle.salt)
    const pkcs8 = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(bundle.wrapIv) },
      wrapper,
      fromBase64(bundle.wrappedPrivateKey),
    )
    return await crypto.subtle.importKey(
      'pkcs8',
      pkcs8,
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt'],
    )
  } catch {
    // A wrong passphrase fails the GCM tag check, which is what we want: no way
    // to tell a wrong passphrase from corrupt data, and no oracle either way.
    return null
  }
}

export async function importPublicKey(publicKeyB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'spki',
    fromBase64(publicKeyB64),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  )
}

export function isEncrypted(value: string): boolean {
  return value.startsWith(CIPHER_PREFIX)
}

/** Encrypts with a fresh AES key per record, wrapped with the group public key. */
export async function encryptText(plain: string, publicKey: CryptoKey): Promise<string> {
  const dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
  ])
  const iv = randomBytes(12)
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    dataKey,
    new TextEncoder().encode(plain),
  )
  const rawDataKey = await crypto.subtle.exportKey('raw', dataKey)
  const wrappedKey = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, publicKey, rawDataKey)

  return (
    CIPHER_PREFIX +
    [
      toBase64(iv),
      toBase64(new Uint8Array(wrappedKey)),
      toBase64(new Uint8Array(cipher)),
    ].join('.')
  )
}

/**
 * Decrypts a record. Text that was written before a passphrase existed is not
 * encrypted, so it is returned unchanged rather than treated as an error.
 */
export async function decryptText(value: string, privateKey: CryptoKey | null): Promise<string> {
  if (!isEncrypted(value)) return value
  if (!privateKey) return ''

  const [ivB64, keyB64, dataB64] = value.slice(CIPHER_PREFIX.length).split('.')
  if (!ivB64 || !keyB64 || !dataB64) return ''

  try {
    const rawDataKey = await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      privateKey,
      fromBase64(keyB64),
    )
    const dataKey = await crypto.subtle.importKey('raw', rawDataKey, 'AES-GCM', false, ['decrypt'])
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(ivB64) },
      dataKey,
      fromBase64(dataB64),
    )
    return new TextDecoder().decode(plain)
  } catch {
    return ''
  }
}
