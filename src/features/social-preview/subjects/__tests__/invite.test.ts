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

describe('loadInviteSubject: the profile read (TASK-25435, ported)', () => {
    beforeEach(() => {
        mockServerFetch.mockReset()
        mockServerFetch.mockResolvedValue(answer(profile()))
    })

    it('reads the inviter profile without a session and returns the badge with its api art', async () => {
        await expect(loadInviteSubject({ code: 'Konrad', badge: 'beta_tester' })).resolves.toEqual({
            kind: 'invite',
            inviter: { name: 'konrad' },
            initiatorLocale: null,
            badge: { code: 'BETA_TESTER', name: 'Beta Tester', art },
        })
        expect(mockServerFetch).toHaveBeenCalledTimes(1)
        expect(mockServerFetch).toHaveBeenCalledWith(
            '/users/username/konrad',
            expect.objectContaining({ method: 'GET', includeAuth: false, timeoutMs: 3000 })
        )
        expect(mockServerFetch.mock.calls[0][1].headers).toBeUndefined()
    })

    it('keeps a handle with a slash inside one path segment', async () => {
        await loadInviteSubject({ code: '../me', badge: 'beta_tester' })
        expect(mockServerFetch).toHaveBeenCalledWith('/users/username/..%2Fme', expect.anything())
    })

    it.each([['..'], ['.'], [''], [null]])('never looks up the code %p', async (code) => {
        await expect(loadInviteSubject({ code, badge: 'beta_tester' })).resolves.toEqual({ kind: 'unreadable' })
        expect(mockServerFetch).not.toHaveBeenCalled()
    })

    it('takes the name from the profile, never from the link', async () => {
        const subject = await loadInviteSubject({ code: 'konrad', badge: 'beta_tester' })
        expect(subject).toMatchObject({ badge: { name: 'Beta Tester' } })
    })

    it('resolves a personal legacy code through the API and localizes the resolved inviter’s badge', async () => {
        mockServerFetch
            .mockResolvedValueOnce(answer({ error: 'Invalid username' }, 400))
            .mockResolvedValueOnce(
                answer({
                    username: 'konrad',
                    attributionResolved: true,
                    onboardingResolved: true,
                    referralOfferEligible: false,
                })
            )
            .mockResolvedValueOnce(answer(profile({ initiatorLocale: 'es-AR' })))
            .mockResolvedValueOnce(answer(profile({ badges: [{ ...betaTester, name: 'Probador Beta' }] })))

        expect(await loadInviteSubject({ code: 'KONRADINVITESYOU610', badge: 'beta_tester' })).toEqual({
            kind: 'invite',
            inviter: { name: 'konrad' },
            initiatorLocale: 'es-AR',
            badge: { code: 'BETA_TESTER', name: 'Probador Beta', art },
        })
        expect(mockServerFetch.mock.calls.map(([path]) => path)).toEqual([
            '/users/username/konradinvitesyou610',
            '/invites/validate',
            '/users/username/konrad',
            '/users/username/konrad',
        ])
        expect(mockServerFetch.mock.calls[1][1]).toMatchObject({ method: 'POST', includeAuth: false, timeoutMs: 3000 })
        expect(mockServerFetch.mock.calls[3][1].headers).toEqual({ 'Accept-Language': 'es-AR' })
    })

    it.each([
        ['SQUIRRELINVITESYOU', { username: 'squirrel', attributionResolved: true, onboardingResolved: true }],
        ['campaign-only', { username: '', attributionResolved: false, onboardingResolved: true }],
    ])('keeps campaign code %s generic', async (code, resolution) => {
        mockServerFetch
            .mockResolvedValueOnce(answer({ error: 'User not found' }, 404))
            .mockResolvedValueOnce(answer(resolution))
        expect(await loadInviteSubject({ code })).toEqual({ kind: 'unreadable' })
        expect(mockServerFetch).toHaveBeenCalledTimes(2)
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
        mockServerFetch.mockResolvedValue(answer(profile({ badges })))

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

    it.each([[404], [400]])('gives an unknown code (%i) the site default, quietly', async (status) => {
        mockServerFetch.mockResolvedValue(answer({ error: 'User not found' }, status))

        await expect(loadInviteSubject({ code: 'nobody' })).resolves.toEqual({ kind: 'unreadable' })
        expect(warn).not.toHaveBeenCalled()
    })

    it.each([
        ['a server error', () => mockServerFetch.mockResolvedValue(answer({ error: 'down' }, 503))],
        ['a timeout', () => mockServerFetch.mockRejectedValue(new Error('timeout'))],
        ['a profile of the wrong shape', () => mockServerFetch.mockResolvedValue(answer({ username: 'konrad' }))],
    ])('gives %s the site default and logs why', async (_case, arrange) => {
        arrange()

        await expect(loadInviteSubject({ code: 'konrad', badge: 'beta_tester' })).resolves.toEqual({
            kind: 'unreadable',
        })
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('invite lookup failed'), expect.anything())
        expect(mockServerFetch).toHaveBeenCalledTimes(1)
    })
})

describe('loadInviteSubject: the inviter’s language (ruling 2)', () => {
    const englishThenSpanish: ProfileReader = async (_username, language) => ({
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
        expect(read.mock.calls).toEqual([['konrad'], ['konrad', 'es-AR']])
    })

    it('sends the card language as Accept-Language on the second read only', async () => {
        mockServerFetch.mockReset()
        mockServerFetch.mockResolvedValue(answer(profile({ initiatorLocale: 'pt-BR' })))

        await loadInviteSubject({ code: 'konrad', badge: 'beta_tester' })

        expect(mockServerFetch.mock.calls[0][1].headers).toBeUndefined()
        expect(mockServerFetch.mock.calls[1][1]).toMatchObject({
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
        mockServerFetch.mockResolvedValue(answer(profile({ badges: [] })))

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
        mockServerFetch.mockResolvedValue(answer({ message: 'not found' }, 404))

        const subject = await loadInviteSubject({ code: 'CallUs555Now', badge: 'BETA_TESTER', demoBadges: 'true' })

        expect(subject).toEqual({ kind: 'unreadable' })
    })

    it('still checks the badge against the demo user’s list', async () => {
        mockDevTools = true
        mockServerFetch.mockResolvedValue(answer(profile({ badges: [] })))

        const subject = await loadInviteSubject({ code: 'konrad', badge: 'NOT_A_BADGE', demoBadges: 'true' })

        expect(subject).toEqual({ kind: 'invite', inviter: { name: 'konrad' }, initiatorLocale: null })
    })

    it('ignores the param on a production build and keeps the live profile’s badges', async () => {
        mockServerFetch.mockResolvedValue(answer(profile({ badges: [] })))

        const subject = await loadInviteSubject({ code: 'konrad', badge: 'BETA_TESTER', demoBadges: 'true' })

        expect(subject).toEqual({ kind: 'invite', inviter: { name: 'konrad' }, initiatorLocale: null })
    })
})
