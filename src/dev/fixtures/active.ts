// Which fixture, if any, this tab is running. Kept tiny and dependency-free:
// api-fetch imports it on every call, and DEV_TOOLS_ENABLED folds it to
// `return null` in a production build.

import { DEV_TOOLS_ENABLED } from '@/constants/dev-tools.consts'

export const FIXTURE_PARAM = '__fixture'

export function isMotionFixture(name: string | null): name is 'motion-deposit' | 'motion-payment' {
    return name === 'motion-deposit' || name === 'motion-payment'
}

/**
 * The one fixture that shows the web "The Peanut app is here" prompt. It
 * outranks every other home modal, so any other fixture hides it: otherwise it
 * would cover the drawer each home fixture exists to show.
 */
export const DOWNLOAD_PROMPT_FIXTURE = 'download-prompt'

/** `route?__fixture=name`, joining correctly when the route carries its own query. */
export function fixtureHref(route: string, name: string): string {
    const url = new URL(route, 'http://fixture.local')
    url.searchParams.set(FIXTURE_PARAM, name)
    return `${url.pathname}${url.search}`
}
// exported for e2e/shots/fixtures.spec.ts, which reads it back through the
// browser to prove fixture mode actually engaged before taking a screenshot.
export const FIXTURE_STORAGE_KEY = 'peanut_fixture'
const JWT_COOKIE = 'jwt-token'
/** The fake session a fixture tab carries. No API knows it; the server never sends it to one (server-respond.ts). */
export const FIXTURE_SESSION_TOKEN = 'fixture'
/**
 * The running fixture's name, for the Next server: it cannot read the tab's
 * sessionStorage, and the receipt routes it serves read the fixture's entries
 * (server-respond.ts). Origin-wide, so the last tab to start a fixture names it.
 */
export const FIXTURE_COOKIE = 'peanut_fixture'

// sessionStorage, not React state or a URL param alone: the app does a lot of
// nuqs/router navigation and the param is dropped on the first route change,
// so a param-only fixture would evaporate. Session scope also means the fake
// session dies with the tab instead of following a developer around.
function stored(): string | null {
    try {
        return window.sessionStorage.getItem(FIXTURE_STORAGE_KEY)
    } catch {
        return null
    }
}

// answers served per fixture sequence; a fixture's start and end reset them,
// so reopening it plays its polled states from the first one again
const sequenceTurns = new Map<string, number>()

/** The next turn of a fixture sequence (Fixture.sequences), from 0. */
export function nextSequenceTurn(key: string): number {
    const turn = sequenceTurns.get(key) ?? 0
    sequenceTurns.set(key, turn + 1)
    return turn
}

function activate(name: string): void {
    sequenceTurns.clear()
    try {
        window.sessionStorage.setItem(FIXTURE_STORAGE_KEY, name)
    } catch {}
    // The frontend only checks that a jwt-token cookie EXISTS (proxy.ts,
    // auth-token.ts). Every API answer is faked, so an opaque value is enough —
    // no real JWT, no login call. Only set it when absent: the cookie is
    // origin-wide, so overwriting would destroy a real session in every tab.
    if (jwtCookieValue() === null) document.cookie = `${JWT_COOKIE}=${FIXTURE_SESSION_TOKEN}; path=/`
    document.cookie = `${FIXTURE_COOKIE}=${encodeURIComponent(name)}; path=/`
}

function jwtCookieValue(): string | null {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${JWT_COOKIE}=([^;]*)`))
    return match ? match[1] : null
}

/** Drops the fixture and the fake session, so the tab behaves normally again. */
export function clearFixture(): void {
    if (typeof window === 'undefined') return
    sequenceTurns.clear()
    try {
        window.sessionStorage.removeItem(FIXTURE_STORAGE_KEY)
    } catch {}
    document.cookie = `${FIXTURE_COOKIE}=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT`
    // only remove the cookie this module wrote — ensureActiveFixture runs on
    // every API call, so while ?__fixture=off sits in the URL an unguarded
    // delete would keep destroying a freshly created real session.
    if (jwtCookieValue() === FIXTURE_SESSION_TOKEN) {
        document.cookie = `${JWT_COOKIE}=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT`
    }
}

/**
 * Name of the running fixture, or null. Reads `?__fixture=<name>` first so a
 * pasted URL always wins, then falls back to the session. `?__fixture=off`
 * clears it.
 *
 * `ensure`, not `get`: promoting a URL param to the session writes
 * sessionStorage and the cookie. Idempotent, so the render-time callers and a
 * StrictMode double-render are both safe.
 */
export function ensureActiveFixture(): string | null {
    if (!DEV_TOOLS_ENABLED || typeof window === 'undefined') return null
    const fromUrl = new URLSearchParams(window.location.search).get(FIXTURE_PARAM)
    if (fromUrl === 'off' || fromUrl === '') {
        clearFixture()
        return null
    }
    if (fromUrl && fromUrl !== stored()) activate(fromUrl)
    return fromUrl ?? stored()
}

/**
 * Read-only twin of ensureActiveFixture, for React render bodies. Same
 * resolution — URL param first, then the session — but zero writes: no
 * sessionStorage, no cookie, and `?__fixture=off` just reads as null.
 *
 * The split: writing during render is a render-phase side effect (unsafe under
 * StrictMode/concurrent rendering), so anything that runs while rendering
 * calls this. The promotion write stays in ensureActiveFixture, which
 * non-render sites (api-fetch, effects, callbacks) keep calling.
 */
export function peekActiveFixture(): string | null {
    if (!DEV_TOOLS_ENABLED || typeof window === 'undefined') return null
    const fromUrl = new URLSearchParams(window.location.search).get(FIXTURE_PARAM)
    if (fromUrl === 'off' || fromUrl === '') return null
    return fromUrl ?? stored()
}

/** Whether the web download prompt may show: no fixture, or its own. */
export function downloadPromptAllowedByFixture(): boolean {
    const fixture = peekActiveFixture()
    return !fixture || fixture === DOWNLOAD_PROMPT_FIXTURE
}
