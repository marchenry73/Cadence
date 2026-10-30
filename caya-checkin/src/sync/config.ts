/**
 * Where the online copy lives.
 *
 * The Cadence Supabase project, in its own `caya` schema — the organisation
 * stays at two projects (see CLAUDE.md), and nothing here can see Cadence's
 * data or the other way round.
 *
 * The key below is the PUBLISHABLE key, which is meant to be in the app: on its
 * own it can do nothing but ask to sign in. Every row is guarded by row-level
 * security tied to the signed-in account (supabase/001_sync.sql). The secret
 * keys are never in this app.
 *
 * This host is also the ONE address the page's Content-Security-Policy allows
 * beyond itself, and src/security/egress.test.ts checks the two agree.
 */
export const SYNC_URL = 'https://eznsmotrmzeryduwkuuf.supabase.co'
export const SYNC_KEY = 'sb_publishable_Wx0YdFNNE6wTU3kWfjD78w_H85R_lgT'

/**
 * Where the app itself is online, for phones and iPads that cannot install the
 * Android file. Shown in Setup so a leader can send it to whoever needs it.
 * Holds only the app — never any data. Empty until the site is published.
 */
export const APP_URL = 'https://caya-bible-study.netlify.app'
