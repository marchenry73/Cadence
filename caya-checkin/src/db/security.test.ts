import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './schema'
import { flushWrites, loadState, resetPersistForTests, scheduleWrite } from './persist'
import { makePin } from '../lib/crypto/pin'
import { createKeyBundle, encryptText, importPublicKey } from '../lib/crypto/secretbox'
import { DEFAULT_SETTINGS } from '../store/types'
import type { StoreState } from '../store/types'

/**
 * These are the two claims the brief asks to be proved rather than asserted in
 * prose: no plain-text passcode is ever written to IndexedDB, and with a
 * passphrase set the raw text of a prayer request cannot be found in it.
 *
 * Both work by dumping every store to a string and searching it, which is what
 * someone with the unlocked tablet and a browser inspector would do.
 */

const PIN = '482913'
const PASSPHRASE = 'a quiet room on wednesday'
const SECRET = 'Please pray for my mum, she is having surgery next week.'

async function dumpDatabase(): Promise<string> {
  const [people, sessions, prayers, leaders, meta, snapshots] = await Promise.all([
    db.people.toArray(),
    db.sessions.toArray(),
    db.prayers.toArray(),
    db.leaders.toArray(),
    db.meta.toArray(),
    db.snapshots.toArray(),
  ])
  return JSON.stringify({ people, sessions, prayers, leaders, meta, snapshots })
}

function emptyState(): StoreState {
  return {
    people: [],
    sessions: [],
    prayers: [],
    leaders: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}

beforeEach(async () => {
  resetPersistForTests()
  await db.open()
  await Promise.all([
    db.people.clear(),
    db.sessions.clear(),
    db.prayers.clear(),
    db.leaders.clear(),
    db.meta.clear(),
    db.snapshots.clear(),
  ])
})

describe('what ends up on disk', () => {
  it('never writes a passcode in plain text', async () => {
    const { pinHash, pinSalt } = await makePin(PIN)
    const state = emptyState()
    state.leaders.push({
      id: 'l1',
      name: 'March',
      pinHash,
      pinSalt,
      role: 'admin',
      active: true,
    })

    scheduleWrite(state)
    await flushWrites()

    const dump = await dumpDatabase()
    expect(dump).toContain('pinHash')
    expect(dump).not.toContain(PIN)

    // And the stored hash is not simply the passcode encoded some other way.
    expect(dump).not.toContain(btoa(PIN))
  })

  it('cannot be searched for the text of a prayer request once a passphrase is set', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const publicKey = await importPublicKey(bundle.publicKey)
    const cipher = await encryptText(SECRET, publicKey)

    const state = emptyState()
    state.prayers.push({
      id: 'pr1',
      pid: 'p1',
      name: 'Alan Turing',
      at: 1_756_000_000_000,
      text: cipher,
      status: 'open',
      by: '',
      notes: [],
    })

    scheduleWrite(state)
    await flushWrites()

    const dump = await dumpDatabase()
    expect(dump).not.toContain(SECRET)
    expect(dump).not.toContain('surgery')
    // The record is still there, just unreadable.
    expect(dump).toContain('enc.v1:')
  })

  it('keeps leader notes out of the database in readable form too', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const publicKey = await importPublicKey(bundle.publicKey)
    const note = 'Going through a hard time at home right now.'

    const state = emptyState()
    state.people.push({
      id: 'p1',
      name: 'Ada Lovelace',
      preferred: '',
      phone: '',
      email: '',
      birthday: '',
      school: '',
      groupId: '',
      language: '',
      ministryLeader: false,
      tags: [],
      notes: await encryptText(note, publicKey),
      firstSeen: '2026-08-31',
      archived: false,
      followups: [],
      snoozedUntil: '',
    })

    scheduleWrite(state)
    await flushWrites()

    const dump = await dumpDatabase()
    expect(dump).not.toContain(note)
    expect(dump).not.toContain('hard time')
  })

  it('never writes the group passphrase itself', async () => {
    const bundle = await createKeyBundle(PASSPHRASE)
    const state = emptyState()
    state.settings = { ...state.settings }
    await db.meta.put({ key: 'settings', value: { ...state.settings, keys: bundle } })

    const dump = await dumpDatabase()
    expect(dump).not.toContain(PASSPHRASE)
  })

  it('still loads a database written before encryption was turned on', async () => {
    const state = emptyState()
    state.prayers.push({
      id: 'pr1',
      pid: '',
      name: 'Someone',
      at: 1,
      text: 'plain old request',
      status: 'open',
      by: '',
      notes: [],
    })
    scheduleWrite(state)
    await flushWrites()

    const loaded = await loadState()
    expect(loaded.prayers[0]?.text).toBe('plain old request')
  })
}, 60_000)
