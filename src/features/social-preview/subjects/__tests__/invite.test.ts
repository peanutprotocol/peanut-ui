/** @jest-environment node */
import { PEANUT_API_URL } from '@/constants/general.consts'
import { loadInviteSubject, type ProfileReader } from '../invite'

// the network edge only: the real usersApi builds the api path and its options
const mockServerFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({
    ...jest.requireActual('@/utils/api-fetch'),
    serverFetch: (path: string, init: unknown) => mockServerFetch(path, init),
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
// DEV_TOOLS_ENABLED is true on dev and preview builds and false on a production build
let mockDevTools = false
jest.mock('@/constants/dev-tools.consts', () => ({
    get DEV_TOOLS_ENABLED() {
        return mockDevTools
    },
}))

const ART_FILE = 'beta_tester.09487e5b3f85.svg'
const betaTester = { code: 'BETA_TESTER', name: 'Beta Tester', iconUrl: `${PEANUT_API_URL}/badges/art/${ART_FILE}` }
const art = `badge:${ART_FILE}`
const profile = (extra: object = {}) => ({
    userId: 'u-konrad',
    username: 'konrad',
    accounts: [],
    badges: [betaTester],
    ...extra,
})
const answer = (body: object, status = 200) => ({
    ok: status < 400,
    status,
    headers: new Headers(),
    json: async () => body,
    text: async () => JSON.stringify(body),
})

const resolved = (username: string, attributionKind = 'PERSONAL') =>
    answer({ username, attributionKind, attributionResolved: true, onboardingResolved: true })
/** The API: the code resolves to konrad, and every profile read gets this answer. */
const api = (profileAnswer: () => unknown, invite: () => unknown = () => resolved('konrad')) =>
    mockServerFetch.mockImplementation(async (path: string) =>
        path === '/invites/validate' ? invite() : profileAnswer()
    )
const paths = () => mockServerFetch.mock.calls.map(([path]) => path)

describe('loadInviteSubject: the profile read (TASK-25435, ported)', () => {
    beforeEach(() => {
        mockServerFetch.mockReset()
        api(() => answer(profile()))
    })

    it('reads the inviter profile without a session and returns the badge with its api art', async () => {
        await expect(loadInviteSubject({ code: 'Konrad', badge: 'beta_tester' })).resolves.toEqual({
            kind: 'invite',
            inviter: { name: 'konrad' },
            initiatorLocale: null,
            badge: { code: 'BETA_TESTER', name: 'Beta Tester', art },
        })
        expect(paths()).toEqual(['/invites/validate', '/users/username/konrad'])
        for (const [, init] of mockServerFetch.mock.calls) expect(init).toMatchObject({ includeAuth: false })
        expect(mockServerFetch.mock.calls[1][1].headers).toBeUndefined()
    })

    it.each([[''], ['  '], ['@'], [null]])('never looks up the code %p', async (code) => {
        await expect(loadInviteSubject({ code, badge: 'beta_tester' })).resolves.toEqual({ kind: 'unreadable' })
        expect(mockServerFetch).not.toHaveBeenCalled()
    })

    it('takes the name from the profile, never from the link', async () => {
        const subject = await loadInviteSubject({ code: 'konrad', badge: 'beta_tester' })
        expect(subject).toMatchObject({ badge: { name: 'Beta Tester' } })
    })

    it('resolves a personal legacy code through the API and localizes the resolved inviter’s badge', async () => {
        mockServerFetch
            .mockResolvedValueOnce(resolved('konrad'))
            .mockResolvedValueOnce(answer(profile({ initiatorLocale: 'es-AR' })))
            .mockResolvedValueOnce(answer(profile({ badges: [{ ...betaTester, name: 'Probador Beta' }] })))

        expect(await loadInviteSubject({ code: 'KONRADINVITESYOU610', badge: 'beta_tester' })).toEqual({
            kind: 'invite',
            inviter: { name: 'konrad' },
            initiatorLocale: 'es-AR',
            badge: { code: 'BETA_TESTER', name: 'Probador Beta', art },
        })
        expect(paths()).toEqual(['/invites/validate', '/users/username/konrad', '/users/username/konrad'])
        expect(JSON.parse(mockServerFetch.mock.calls[0][1].body)).toEqual({ inviteCode: 'konradinvitesyou610' })
        expect(mockServerFetch.mock.calls[2][1].headers).toEqual({ 'Accept-Language': 'es-AR' })
    })

    // the API says which codes are the company's; its profile exists and must not be named
    it.each(['squirrel', 'SQUIRRELINVITESYOU', 'stain'])('names nobody for the company code %s', async (code) => {
        api(
            () => answer(profile({ username: 'squirrel' })),
            () => resolved('squirrel', 'SYSTEM')
        )
        expect(await loadInviteSubject({ code, badge: 'beta_tester' })).toEqual({ kind: 'app' })
        expect(paths()).toEqual(['/invites/validate'])
    })

    it('keeps a campaign-only code generic', async () => {
        api(
            () => answer(profile()),
            () =>
                answer(
                    {
                        attributionResolved: false,
                        onboardingResolved: false,
                        message: 'campaign only',
                        legacyAcquisition: { campaignTag: 'arbiverse' },
                    },
                    409
                )
        )
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
        expect(await loadInviteSubject({ code: 'arbiverseinvitesyou' })).toEqual({ kind: 'unreadable' })
        expect(paths()).toEqual(['/invites/validate'])
        expect(warn).not.toHaveBeenCalled()
        warn.mockRestore()
    })

    it.each([
        ['a prototype key', 'constructor', [betaTester]],
        ['another prototype key', '__proto__', [betaTester]],
        ['an unknown code', 'not_a_badge', [betaTester]],
        ['a hidden badge (the api leaves it out of the profile)', 'shhhhh', [betaTester]],
        ['an ended badge', 'beta_tester', [{ ...betaTester, isActive: false }]],
        ['a badge the inviter does not hold', 'beta_tester', []],
        ['a badge with no art', 'future_badge', [{ ...betaTester, code: 'FUTURE_BADGE', iconUrl: null }]],
        ['a retired local art path', 'beta_tester', [{ ...betaTester, iconUrl: '/badges/beta_tester.svg' }]],
        ['art on another host', 'beta_tester', [{ ...betaTester, iconUrl: 'https://evil.example/badges/art/a.svg' }]],
        ['no badge at all', null, [betaTester]],
    ])('keeps the plain invite for %s', async (_case, badge, badges) => {
        api(() => answer(profile({ badges })))

        const subject = await loadInviteSubject({ code: 'konrad', badge })

        expect(subject).toEqual({ kind: 'invite', inviter: { name: 'konrad' }, initiatorLocale: null })
    })
})

describe('loadInviteSubject: when the read fails', () => {
    let warn: jest.SpyInstance
    beforeEach(() => {
        mockServerFetch.mockReset()
        warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    })
    afterEach(() => warn.mockRestore())

    it('gives an unknown code the site default, quietly', async () => {
        mockServerFetch.mockResolvedValue(answer({ error: 'Invalid Invite' }, 400))

        await expect(loadInviteSubject({ code: 'nobody' })).resolves.toEqual({ kind: 'unreadable' })
        expect(warn).not.toHaveBeenCalled()
        expect(paths()).toEqual(['/invites/validate'])
    })

    it.each<[string, () => void]>([
        [
            'a failed code lookup',
            () =>
                api(
                    () => answer(profile()),
                    () => answer({ error: 'down' }, 503)
                ),
        ],
        ['a failed profile read', () => api(() => answer({ error: 'down' }, 503))],
        ['a profile of the wrong shape', () => api(() => answer({ username: 'konrad' }))],
    ])('gives %s the site default and logs why', async (_case, arrange) => {
        arrange()

        await expect(loadInviteSubject({ code: 'konrad', badge: 'beta_tester' })).resolves.toEqual({
            kind: 'unreadable',
        })
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('invite lookup failed'), expect.anything())
    })
})

describe('loadInviteSubject: one 3 s budget for the whole lookup', () => {
    let budget: AbortController
    let timeout: jest.SpyInstance
    beforeEach(() => {
        mockServerFetch.mockReset()
        budget = new AbortController()
        timeout = jest.spyOn(AbortSignal, 'timeout').mockReturnValue(budget.signal)
        jest.spyOn(console, 'warn').mockImplementation(() => undefined)
        jest.spyOn(console, 'error').mockImplementation(() => undefined)
    })
    afterEach(() => jest.restoreAllMocks())

    // the real transport rejects when its caller's signal aborts
    const stalls = (init: { signal: AbortSignal }) =>
        new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))

    it('gives every read the same signal', async () => {
        api(() => answer(profile({ initiatorLocale: 'es-AR' })))
        await loadInviteSubject({ code: 'konrad', badge: 'beta_tester' })

        expect(timeout).toHaveBeenCalledTimes(1)
        expect(timeout).toHaveBeenCalledWith(3000)
        expect(mockServerFetch).toHaveBeenCalledTimes(3)
        for (const [, init] of mockServerFetch.mock.calls) expect(init.signal).toBe(budget.signal)
    })

    it.each([0, 1])('gives up when read %i stalls past the budget', async (stalled) => {
        let call = 0
        mockServerFetch.mockImplementation((path: string, init: { signal: AbortSignal }) => {
            if (call++ === stalled) {
                queueMicrotask(() => budget.abort(new Error('timeout')))
                return stalls(init)
            }
            return Promise.resolve(path === '/invites/validate' ? resolved('konrad') : answer(profile()))
        })
        await expect(loadInviteSubject({ code: 'konrad' })).resolves.toEqual({ kind: 'unreadable' })
        expect(mockServerFetch).toHaveBeenCalledTimes(stalled + 1)
    })
})

describe('loadInviteSubject: the inviter’s language (ruling 2)', () => {
    const signal = expect.any(AbortSignal)
    beforeEach(() => {
        mockServerFetch.mockReset()
        mockServerFetch.mockResolvedValue(resolved('konrad'))
    })
    const englishThenSpanish: ProfileReader = async (_username, _signal, language) => ({
        username: 'konrad',
        initiatorLocale: 'es-AR',
        badges: [{ ...betaTester, description: null, name: language === 'es-AR' ? 'Probador Beta' : 'Beta Tester' }],
    })

    it('passes the stored language on and reads the badge name again in it', async () => {
        const read = jest.fn(englishThenSpanish)

        const subject = await loadInviteSubject({ code: 'konrad', badge: 'beta_tester' }, read)

        expect(subject).toEqual({
            kind: 'invite',
            inviter: { name: 'konrad' },
            initiatorLocale: 'es-AR',
            badge: { code: 'BETA_TESTER', name: 'Probador Beta', art },
        })
        expect(read.mock.calls).toEqual([
            ['konrad', signal],
            ['konrad', signal, 'es-AR'],
        ])
    })

    it('sends the card language as Accept-Language on the second read only', async () => {
        api(() => answer(profile({ initiatorLocale: 'pt-BR' })))

        await loadInviteSubject({ code: 'konrad', badge: 'beta_tester' })

        expect(mockServerFetch.mock.calls[1][1].headers).toBeUndefined()
        expect(mockServerFetch.mock.calls[2][1]).toMatchObject({
            includeAuth: false,
            headers: { 'Accept-Language': 'pt-BR' },
        })
    })

    it('keeps the first name when the second read fails', async () => {
        const read = jest.fn(englishThenSpanish).mockImplementationOnce(englishThenSpanish)
        read.mockRejectedValueOnce(new Error('down'))

        const subject = await loadInviteSubject({ code: 'konrad', badge: 'beta_tester' }, read)

        expect(subject).toMatchObject({ initiatorLocale: 'es-AR', badge: { name: 'Beta Tester' } })
    })

    it('reads once for a plain invite in any language, and draws no badge', async () => {
        const read = jest.fn(englishThenSpanish)
        const subject = await loadInviteSubject({ code: 'konrad' }, read)
        expect(subject).toEqual({ kind: 'invite', inviter: { name: 'konrad' }, initiatorLocale: 'es-AR' })
        expect(read).toHaveBeenCalledTimes(1)
    })
})

describe('loadInviteSubject: the demo badges (round 6 X3, ported)', () => {
    beforeEach(() => mockServerFetch.mockReset())
    afterEach(() => {
        mockDevTools = false
    })

    it('swaps in the demo user’s badges outside production, for the real inviter', async () => {
        mockDevTools = true
        api(() => answer(profile({ badges: [] })))

        const subject = await loadInviteSubject({ code: 'konrad', badge: 'BETA_TESTER', demoBadges: 'true' })

        expect(subject).toEqual({
            kind: 'invite',
            inviter: { name: 'konrad' },
            initiatorLocale: null,
            badge: { code: 'BETA_TESTER', name: 'Beta Tester', art },
        })
    })

    it('never names an inviter who does not exist', async () => {
        mockDevTools = true
        mockServerFetch.mockResolvedValue(answer({ error: 'Invalid Invite' }, 400))

        const subject = await loadInviteSubject({ code: 'CallUs555Now', badge: 'BETA_TESTER', demoBadges: 'true' })

        expect(subject).toEqual({ kind: 'unreadable' })
    })

    it('still checks the badge against the demo user’s list', async () => {
        mockDevTools = true
        api(() => answer(profile({ badges: [] })))

        const subject = await loadInviteSubject({ code: 'konrad', badge: 'NOT_A_BADGE', demoBadges: 'true' })

        expect(subject).toEqual({ kind: 'invite', inviter: { name: 'konrad' }, initiatorLocale: null })
    })

    it('ignores the param on a production build and keeps the live profile’s badges', async () => {
        api(() => answer(profile({ badges: [] })))

        const subject = await loadInviteSubject({ code: 'konrad', badge: 'BETA_TESTER', demoBadges: 'true' })

        expect(subject).toEqual({ kind: 'invite', inviter: { name: 'konrad' }, initiatorLocale: null })
    })
})
