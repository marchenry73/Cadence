import { useEffect, useState } from 'react'
import { useKeys } from '../store/KeyProvider'
import { isEncrypted } from '../lib/crypto/secretbox'

/**
 * Renders text that may be encrypted at rest. Anything unreadable says so
 * plainly rather than showing an empty space, which would look like the request
 * was never written down.
 */
export function Secret({ value }: { value: string }) {
  const { decrypt, unlocked, enabled } = useKeys()
  const [plain, setPlain] = useState(() => (isEncrypted(value) ? '' : value))

  useEffect(() => {
    let cancelled = false
    if (!isEncrypted(value)) {
      setPlain(value)
      return
    }
    void decrypt(value).then((text) => {
      if (!cancelled) setPlain(text)
    })
    return () => {
      cancelled = true
    }
  }, [value, decrypt, unlocked])

  if (isEncrypted(value) && !plain) {
    return (
      <span className="locked-text">
        {enabled && !unlocked
          ? 'Locked. Unlock with the group passphrase in Setup to read this.'
          : 'This could not be unlocked.'}
      </span>
    )
  }
  return <>{plain}</>
}
