// Answers the Next server's own API calls for fixture tabs. A fixture lives in
// the tab's sessionStorage, so the server cannot see which one is running, yet
// a fixture's receipt still asks the server for its entry: the transaction
// drawer prefetches /receipt/<id>/pdf, whose route reads GET /history/<id>.
// Without this, CI sent those synthetic ids to whatever API the build pointed
// at, which was production when none was set. Loaded lazily from api-fetch,
// behind DEV_TOOLS_ENABLED, so production builds drop it.

import { DEMO_HISTORY_ENTRIES } from '@/constants/demo-data'
import { FIXTURE_SESSION_TOKEN } from './active'
import { mergeFixtureAnswer } from './merge'
import { FIXTURES } from './registry'

const JSON_HEADERS = { 'content-type': 'application/json' }
const HISTORY_ENTRY_PATH = /^\/history\/([^/?#]+)(?:[?#]|$)/

type HistoryList = { entries?: Array<{ uuid?: string }> }

/**
 * A fixture's history entry by its id, as the tab running that fixture reads
 * it. One id can show different states in different fixtures, and the server
 * cannot tell which fixture asks, so the first fixture that has the id answers.
 */
export function fixtureHistoryEntry(entryId: string): unknown {
    const key = `GET /history/${entryId}`
    for (const fixture of Object.values(FIXTURES)) {
        const override = fixture.responses?.[key]
        if (override !== undefined) {
            // the tab merges an override onto the demo entry; a complete response stands alone
            return fixture.completeResponses?.includes(key)
                ? override
                : mergeFixtureAnswer(DEMO_HISTORY_ENTRIES[0], override)
        }
        const sequence = fixture.sequences?.[key]
        if (sequence?.length) return sequence[sequence.length - 1]
        const listed = (fixture.responses?.['GET /users/history'] as HistoryList | undefined)?.entries?.find(
            (entry) => entry.uuid === entryId
        )
        if (listed) return listed
    }
    return undefined
}

/**
 * The fixture layer's answer to a server-side API call, or null when the call
 * is not a fixture's and may go to the API.
 */
export function fixtureServerRespond(path: string, options?: RequestInit): Response | null {
    const method = (options?.method ?? 'GET').toUpperCase()
    const entryId = HISTORY_ENTRY_PATH.exec(path)?.[1]
    if (method === 'GET' && entryId) {
        const entry = fixtureHistoryEntry(decodeURIComponent(entryId))
        if (entry !== undefined) return new Response(JSON.stringify(entry), { status: 200, headers: JSON_HEADERS })
    }
    // The receipt routes forward the tab's jwt-token cookie, and in a fixture
    // tab that is the fake session. No API knows it, so answer as one would.
    if (new Headers(options?.headers).get('authorization') === `Bearer ${FIXTURE_SESSION_TOKEN}`) {
        return new Response(JSON.stringify({ error: 'fixture session' }), { status: 401, headers: JSON_HEADERS })
    }
    return null
}
