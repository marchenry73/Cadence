import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * A ~60 line router over the History API. Four routes is not worth a dependency.
 * Paths are matched by prefix so /app/people resolves to the /app screen.
 */
export type Route = '/' | '/leaders' | '/app' | '/signin'

const ROUTES: Route[] = ['/leaders', '/app', '/signin']

export function resolve(pathname: string): Route {
  const match = ROUTES.find((r) => pathname === r || pathname.startsWith(r + '/'))
  return match ?? '/'
}

interface RouterValue {
  path: string
  route: Route
  navigate: (to: string) => void
}

const RouterContext = createContext<RouterValue | null>(null)

export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(() => window.location.pathname)

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname) return
    window.history.pushState({}, '', to)
    setPath(to)
  }, [])

  const value = useMemo<RouterValue>(
    () => ({ path, route: resolve(path), navigate }),
    [path, navigate],
  )

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
}

export function useRouter(): RouterValue {
  const value = useContext(RouterContext)
  if (!value) throw new Error('useRouter must be used inside a RouterProvider')
  return value
}

/** A real anchor, so middle-click and "open in new tab" still behave. */
export function Link({
  to,
  children,
  ...rest
}: { to: string; children: ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  const { navigate } = useRouter()
  return (
    <a
      href={to}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        navigate(to)
      }}
      {...rest}
    >
      {children}
    </a>
  )
}
