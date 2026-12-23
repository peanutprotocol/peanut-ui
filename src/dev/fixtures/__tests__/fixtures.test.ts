import { existsSync, readdirSync } from 'fs'
import { join } from 'path'
import { FIXTURES } from '@/dev/fixtures/registry'
import { openApiDecoder } from '@/utils/api-decode'

const names = Object.keys(FIXTURES)

const APP_DIR = join(process.cwd(), 'src', 'app', '(mobile-ui)')

// A dynamic segment is a real route: /add-money/argentina is served by add-money/[country].
// A fixture route may carry a query string (deep-linked flow steps) — only the
// pathname resolves against the filesystem.
function routeExists(route: string): boolean {
    const pathname = new URL(route, 'http://fixture.local').pathname
    if (['', '(setup)'].some((group) => existsSync(join(process.cwd(), 'src', 'app', group, pathname, 'page.tsx'))))
        return true
    // a fixture may open a route with its own query (nuqs URL state)
    const segments = pathname.split('/').filter(Boolean)
    // a page outside the app shell, such as the shared receipt page, sits in its own folder under src/app
    const ownFolder = segments.length > 0 ? join(process.cwd(), 'src', 'app', segments[0]) : undefined
    if (ownFolder && existsSync(ownFolder) && pageAt(ownFolder, segments.slice(1))) return true
    return pageAt(APP_DIR, segments)
}

function pageAt(root: string, segments: string[]): boolean {
    let dir = root
    for (const segment of segments) {
        if (existsSync(join(dir, segment))) {
            dir = join(dir, segment)
            continue
        }
        const dynamic = readdirSync(dir).find((entry) => entry.startsWith('['))
        if (!dynamic) return false
        dir = join(dir, dynamic)
    }
    return existsSync(join(dir, 'page.tsx'))
}

describe('fixture registry', () => {
    it('shows the USD corridor task alongside Home actions', () => {
        expect(FIXTURES['home-verification-needed'].responses?.['GET /users/me']).toEqual(
            expect.objectContaining({
                capabilities: expect.objectContaining({
                    nextActions: [expect.objectContaining({ key: 'bridge-hosted:proof-of-address', currency: 'USD' })],
                }),
            })
        )
    })

    // api#1816: an identity approved with bank accounts ticked parks Bridge until
    // the proof of address arrives on its own supplement action.
    it('parks a Bridge rail on its proof-of-address supplement', () => {
        const me = FIXTURES['bank-proof-of-address-supplement'].responses?.['GET /users/me'] as {
            capabilities: { rails: Array<Record<string, unknown>>; nextActions: Array<Record<string, unknown>> }
        }
        expect(me.capabilities.rails[0]).toEqual(
            expect.objectContaining({
                provider: 'bridge',
                status: 'blocked',
                reason: expect.objectContaining({ code: 'requirements_missing' }),
                blockingActions: ['supplement:bridge'],
            })
        )
        expect(me.capabilities.nextActions).toEqual([expect.objectContaining({ key: 'supplement:bridge' })])
    })

    // api#2352 sends the refusal's time, which places its Activity row; some refusals still come without one
    it.each([
        ['home-activity-not-approved', true],
        ['home-activity-not-approved-no-time', false],
    ])('%s: provider refusals carry a since: %s', (name, timed) => {
        const refused: Array<{ since?: string }> = []
        const collect = (value: unknown) => {
            if (!value || typeof value !== 'object') return
            // a provider's no; a region that does not offer the feature is refused too, but shows no row
            if ((value as { reason?: unknown }).reason === 'provider_rejected')
                refused.push(value as { since?: string })
            Object.values(value).forEach(collect)
        }
        collect(FIXTURES[name].responses?.['GET /users/me'])
        expect(refused.length).toBeGreaterThan(0)
        for (const entry of refused) expect(typeof entry.since === 'string').toBe(timed)
    })

    it('has unique kebab-case names', () => {
        expect(new Set(names).size).toBe(names.length)
        for (const name of names) expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    })

    // A fixture whose route was renamed or deleted opens a 404 and looks like the
    // fixture is broken. The name also becomes a screenshot filename, so a stale
    // route quietly rots a screenshot job.
    it('points every fixture at a route that exists', () => {
        for (const [name, fixture] of Object.entries(FIXTURES)) {
            for (const route of [fixture.route, fixture.landsOn].filter((r): r is string => !!r))
                expect(routeExists(route) ? route : `${name} → missing ${route}`).toBe(route)
        }
    })

    it.each(['rewards', 'huge-rewards-cash', 'empty-rewards'])(
        '%s mocks GET /rewards with a schema-valid v3 response',
        (name) => {
            const fixture = FIXTURES[name]
            expect(fixture.completeResponses).toContain('GET /rewards')
            const payload = fixture.responses?.['GET /rewards'] as { rewardsV3Screen?: boolean } | undefined
            expect(payload?.rewardsV3Screen).toBe(true)
            expect(openApiDecoder('GET /rewards').decode(payload)).toMatchObject({ ok: true })
        }
    )
})

// The whole system hangs off one build-time constant. If that gate ever stops
// holding, a production build ships fake API answers to real users.
describe('production gate', () => {
    beforeEach(() => {
        jest.resetModules()
        window.history.replaceState({}, '', '/?__fixture=home')
        window.sessionStorage.setItem('peanut_fixture', 'home')
    })

    afterEach(() => {
        window.sessionStorage.clear()
        window.history.replaceState({}, '', '/')
    })

    it('reports no fixture when dev tools are disabled', () => {
        jest.doMock('@/constants/dev-tools.consts', () => ({ DEV_TOOLS_ENABLED: false }))
        const { ensureActiveFixture } = require('@/dev/fixtures/active')
        expect(ensureActiveFixture()).toBeNull()
    })

    it('reports the fixture when dev tools are enabled', () => {
        jest.doMock('@/constants/dev-tools.consts', () => ({ DEV_TOOLS_ENABLED: true }))
        const { ensureActiveFixture } = require('@/dev/fixtures/active')
        expect(ensureActiveFixture()).toBe('home')
    })
})
