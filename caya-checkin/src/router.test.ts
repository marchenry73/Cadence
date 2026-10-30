import { describe, expect, it } from 'vitest'
import { resolve } from './router'

describe('resolve', () => {
  it('sends the bare root to the check-in screen', () => {
    expect(resolve('/')).toBe('/')
  })

  it('resolves the two named routes', () => {
    expect(resolve('/leaders')).toBe('/leaders')
    expect(resolve('/app')).toBe('/app')
  })

  it('matches nested paths to their parent route', () => {
    expect(resolve('/app/people')).toBe('/app')
    expect(resolve('/app/reports/2026-08-31')).toBe('/app')
  })

  it('does not match a route that is merely a prefix of another word', () => {
    expect(resolve('/apples')).toBe('/')
    expect(resolve('/leadership')).toBe('/')
  })

  it('falls back to check-in for anything unknown', () => {
    expect(resolve('/nope')).toBe('/')
  })
})
