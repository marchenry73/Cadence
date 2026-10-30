/**
 * Guards the "any network request is a bug" rule for the whole test suite.
 * A test that triggers a request fails loudly instead of quietly succeeding.
 */
const forbid = (name: string) => () => {
  throw new Error(`${name} was called. This app must never touch the network.`)
}

Object.defineProperty(globalThis, 'fetch', { value: forbid('fetch'), writable: true })
Object.defineProperty(globalThis, 'XMLHttpRequest', {
  value: class {
    constructor() {
      forbid('XMLHttpRequest')()
    }
  },
  writable: true,
})
