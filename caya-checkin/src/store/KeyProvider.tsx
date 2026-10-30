import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  createKeyBundle,
  decryptText,
  encryptText,
  importPublicKey,
  isEncrypted,
  unlockPrivateKey,
} from '../lib/crypto/secretbox'
import type { KeyBundle } from '../lib/crypto/secretbox'

/**
 * Holds the group's encryption keys for the life of the tab.
 *
 * The public key is loaded whenever a bundle exists, so the check-in screen can
 * encrypt without anyone signing in. The private key only appears here after a
 * leader types the group passphrase, and it is never written anywhere.
 */

interface KeyValue {
  bundle: KeyBundle | null
  unlocked: boolean
  /** True when a passphrase has been set for this group. */
  enabled: boolean
  setUp: (passphrase: string) => Promise<KeyBundle>
  unlock: (passphrase: string) => Promise<boolean>
  lock: () => void
  encrypt: (plain: string) => Promise<string>
  decrypt: (value: string) => Promise<string>
  adopt: (bundle: KeyBundle | null) => void
}

const KeyContext = createContext<KeyValue | null>(null)

export function KeyProvider({ children }: { children: ReactNode }) {
  const [bundle, setBundle] = useState<KeyBundle | null>(null)
  const [publicKey, setPublicKey] = useState<CryptoKey | null>(null)
  const [privateKey, setPrivateKey] = useState<CryptoKey | null>(null)

  const adopt = useCallback((next: KeyBundle | null) => {
    setBundle(next)
    setPrivateKey(null)
    if (!next) {
      setPublicKey(null)
      return
    }
    void importPublicKey(next.publicKey).then(setPublicKey, () => setPublicKey(null))
  }, [])

  const setUp = useCallback(async (passphrase: string) => {
    const next = await createKeyBundle(passphrase)
    setBundle(next)
    setPublicKey(await importPublicKey(next.publicKey))
    setPrivateKey(await unlockPrivateKey(next, passphrase))
    return next
  }, [])

  const unlock = useCallback(
    async (passphrase: string) => {
      if (!bundle) return false
      const key = await unlockPrivateKey(bundle, passphrase)
      setPrivateKey(key)
      return key !== null
    },
    [bundle],
  )

  const lock = useCallback(() => setPrivateKey(null), [])

  const encrypt = useCallback(
    async (plain: string) => {
      // With no passphrase set the text is stored as typed, and Setup carries a
      // standing warning saying exactly that.
      if (!publicKey || !plain) return plain
      return encryptText(plain, publicKey)
    },
    [publicKey],
  )

  const decrypt = useCallback(
    async (value: string) => {
      if (!isEncrypted(value)) return value
      return decryptText(value, privateKey)
    },
    [privateKey],
  )

  const value = useMemo<KeyValue>(
    () => ({
      bundle,
      unlocked: privateKey !== null,
      enabled: bundle !== null,
      setUp,
      unlock,
      lock,
      encrypt,
      decrypt,
      adopt,
    }),
    [bundle, privateKey, setUp, unlock, lock, encrypt, decrypt, adopt],
  )

  return <KeyContext.Provider value={value}>{children}</KeyContext.Provider>
}

export function useKeys(): KeyValue {
  const value = useContext(KeyContext)
  if (!value) throw new Error('useKeys must be used inside a KeyProvider')
  return value
}
