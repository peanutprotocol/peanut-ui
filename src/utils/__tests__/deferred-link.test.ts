// deferred deep linking payload: the string that survives the app-store hop.
// build on web, parse back after install — the round-trip is the contract.
import {
    applyDeferredPayload,
    buildDeferredPayload,
    androidClipboardHandoff,
    CLIPBOARD_HANDOFF_CLOCK_SKEW_MS,
    CLIPBOARD_HANDOFF_TTL_MS,
    copyAndroidClipboardHandoff,
    clipboardHandoffString,
    closeAndroidClipboardHandoff,
    parseDeferredPayload,
    parseReferrerCampaign,
    playStoreUrlWithReferrer,
    restoreDeferredContext,
    clipboardMayHoldHandoff,
    pasteClipboardHandoff,
    APP_LOCALE_KEY,
    MAX_PLAY_REFERRER_LENGTH,
} from '../deferred-link'
import { hasNativeSession } from '../auth-token'
import { isAndroidNative, isIOSNative } from '../capacitor'
import { clipboardHasStrings, clipboardHasProbableWebUrl } from '../clipboard-detect'
import { saveToCookie } from '../cookie-url.utils'
import {
    SIGNUP_ATTRIBUTION_COOKIE,
    captureSignupAttribution,
    ensureSignupAttributionForRegistration,
    readSignupAttribution,
} from '../signup-attribution'
import {
    bindInviteToUser,
    readInviteCode,
    readInviteIntent,
    readInviteSource,
    readInviteUserId,
    stashAcquisitionInvite,
    stashInvite,
} from '../invite-stash'
import { EInviteType } from '@/services/services.types'
import { getPendingBadgeCampaigns } from '@/components/Invites/badge-campaign-context'
import publicAttributionPaths from '@/constants/signup-attribution-paths.generated.json'
import {
    parseDeferredPayload as parseLegacyDeferredPayload,
    parseSignupAttribution as parseLegacySignupAttribution,
} from './fixtures/legacy-native-attribution'

const getReferrer = jest.fn()

jest.mock('@capacitor/core', () => ({
    registerPlugin: jest.fn(() => ({ getReferrer: () => getReferrer() })),
}))

// saveToCookie moved to cookie-url.utils so deep-link handling stops pulling
// general.utils' chain/token catalogs; spy on it where it now lives.
jest.mock('../cookie-url.utils', () => {
    const actual = jest.requireActual('../cookie-url.utils')
    return { ...actual, saveToCookie: jest.fn(actual.saveToCookie) }
})

jest.mock('../capacitor', () => ({
    isCapacitor: jest.fn(() => false),
    getPlatform: jest.fn(() => 'web'),
    isAndroidNative: jest.fn(() => false),
    isIOSNative: jest.fn(() => false),
    isNativeBridge: jest.fn(() => true),
}))

jest.mock('../auth-token', () => ({
    ...jest.requireActual('../auth-token'),
    hasNativeSession: jest.fn(() => Promise.resolve(false)),
}))

jest.mock('../clipboard-detect', () => ({
    clipboardHasStrings: jest.fn(() => Promise.resolve(false)),
    clipboardHasProbableWebUrl: jest.fn(() => Promise.resolve(false)),
}))

const clipboardRead = jest.fn()
const clipboardWrite = jest.fn()
jest.mock('@capacitor/clipboard', () => ({
    Clipboard: { read: () => clipboardRead(), write: (o: unknown) => clipboardWrite(o) },
}))

const preferencesSet = jest.fn(async (_o: unknown) => {})
jest.mock('@capacitor/preferences', () => ({
    Preferences: { set: (o: unknown) => preferencesSet(o) },
}))

const posthogCapture = jest.fn()
const posthogRegister = jest.fn()
const posthogAlias = jest.fn()
const posthogRegisterOnce = jest.fn()
const posthogDistinctId = jest.fn<string | undefined, []>()
const posthogIsIdentified = jest.fn<boolean, []>()
const posthogOptedOut = jest.fn<boolean, []>(() => false)
jest.mock('posthog-js', () => ({
    __esModule: true,
    default: {
        has_opted_out_capturing: () => posthogOptedOut(),
        capture: (...args: unknown[]) => posthogCapture(...args),
        register: (...args: unknown[]) => posthogRegister(...args),
        alias: (...args: unknown[]) => posthogAlias(...args),
        register_once: (...args: unknown[]) => posthogRegisterOnce(...args),
        get_distinct_id: () => posthogDistinctId(),
        _isIdentified: () => posthogIsIdentified(),
    },
}))

const mockIsAndroidNative = isAndroidNative as jest.MockedFunction<typeof isAndroidNative>
const mockIsIOSNative = isIOSNative as jest.MockedFunction<typeof isIOSNative>
const mockClipboardHasStrings = clipboardHasStrings as jest.MockedFunction<typeof clipboardHasStrings>
const mockClipboardHasProbableWebUrl = clipboardHasProbableWebUrl as jest.MockedFunction<
    typeof clipboardHasProbableWebUrl
>
const mockSaveToCookie = saveToCookie as jest.MockedFunction<typeof saveToCookie>
const mockHasNativeSession = hasNativeSession as jest.MockedFunction<typeof hasNativeSession>

const clearCookies = () => {
    for (const cookie of document.cookie.split(';')) {
        const key = cookie.trim().split('=')[0]
        if (key) document.cookie = `${key}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
    }
}

beforeEach(() => {
    process.env.NEXT_PUBLIC_CAPACITOR_BUILD = 'false'
    Object.defineProperty(document, 'referrer', { configurable: true, value: '' })
    jest.clearAllMocks()
    mockIsAndroidNative.mockReturnValue(false)
    mockIsIOSNative.mockReturnValue(false)
    mockHasNativeSession.mockResolvedValue(false)
    localStorage.clear()
    clearCookies()
    window.history.replaceState({}, '', '/')
})

describe('compatibility with installed native decoders', () => {
    const storeHandoff = (payload: string, store: 'android' | 'ios') =>
        store === 'android'
            ? new URL(playStoreUrlWithReferrer(payload)).searchParams.get('referrer')!
            : clipboardHandoffString(payload)
    const compactToken = (first: Record<string, unknown>) =>
        btoa(
            JSON.stringify({
                v: 1,
                j: '33333333-3333-4333-8333-333333333333',
                p: 'web',
                f: { t: Date.now(), s: 'newsletter', c: 'fall', ...first },
            })
        )
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '')

    it('pins the old decoder failure that would discard an entire tagged journey', () => {
        const handoff = `pnutdl=1&at=${compactToken({ p: '/en/deposit/from-coinbase' })}`
        expect(parseLegacyDeferredPayload(handoff)?.attribution).toBeUndefined()
        expect(parseDeferredPayload(handoff)?.attribution?.firstTouch.path).toBe('/en/deposit/from-coinbase')
    })

    it.each(['android', 'ios'] as const)(
        'preserves campaigns on old apps and content on new apps for every public %s landing',
        (store) => {
            for (const path of publicAttributionPaths) {
                clearCookies()
                window.history.replaceState({}, '', `${path}?utm_source=newsletter&utm_campaign=fall`)
                Object.defineProperty(document, 'referrer', { configurable: true, value: 'https://www.google.com/' })
                const web = captureSignupAttribution({ includeDocumentReferrer: true })!
                const payload = buildDeferredPayload('/home', 'alice', store)
                if (store === 'android') {
                    expect(encodeURIComponent(payload).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
                }
                const handoff = storeHandoff(payload, store)
                const oldApp = parseLegacyDeferredPayload(handoff)
                const newApp = parseDeferredPayload(handoff)
                const oldAcceptedPath = parseLegacySignupAttribution(JSON.stringify(web)) !== null
                const { path: _path, ...campaignTouch } = web.firstTouch
                expect({ path, attribution: oldApp?.attribution }).toEqual({
                    path,
                    attribution: {
                        ...web,
                        captureMethod: 'deferred_link',
                        firstTouch: { ...campaignTouch, ...(oldAcceptedPath ? { path } : {}) },
                        firstContentTouch: undefined,
                        lastTouch: undefined,
                    },
                })
                expect(newApp?.attribution).toEqual({ ...web, captureMethod: 'deferred_link', lastTouch: undefined })
                expect(oldApp?.invite).toBe('alice')
                expect(newApp?.invite).toBe('alice')
            }
        }
    )

    it.each(['android', 'ios'] as const)(
        'keeps distinct first, content and last campaign touches on an old %s app',
        (store) => {
            const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
            const context = {
                schemaVersion: '1',
                journeyId: '33333333-3333-4333-8333-333333333333',
                platform: 'web',
                analyticsState: 'enabled',
                captureMethod: 'browser',
                firstTouch: { occurredAt: minutesAgo(30), utmSource: 'a', path: '/home' },
                firstContentTouch: { occurredAt: minutesAgo(20), utmCampaign: 'b', path: '/en/argentina' },
                lastTouch: {
                    occurredAt: minutesAgo(1),
                    referrerHost: 'news.example',
                    path: '/en/deposit/from-coinbase',
                },
            }
            saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, context)
            const handoff = storeHandoff(buildDeferredPayload('/home', undefined, store), store)
            const oldApp = parseLegacyDeferredPayload(handoff)
            expect(oldApp?.attribution).toEqual({
                ...context,
                captureMethod: 'deferred_link',
                firstContentTouch: { occurredAt: context.firstContentTouch.occurredAt, utmCampaign: 'b' },
                lastTouch: { occurredAt: context.lastTouch.occurredAt, referrerHost: 'news.example' },
            })
            expect(parseDeferredPayload(handoff)?.attribution).toEqual({ ...context, captureMethod: 'deferred_link' })
        }
    )

    it.each([
        '/en/alice',
        '/en/profile',
        '/en/claim/secret',
        '/en/deposit/from-550e8400-e29b-41d4-a716-446655440000',
        '/en/deposit/from-0x0000000000000000000000000000000000000001',
        '/en/blog/alice@example.com',
        '/en/blog/alice%40example.com',
        '/en/deposit/../profile',
        '/zz/argentina',
        '/en/withdraw/to-bank/private',
    ])('validates the new path field without accepting private data: %s', (path) => {
        const handoff = `pnutdl=1&at=${compactToken({ u: path })}`
        for (const parse of [parseDeferredPayload, parseLegacyDeferredPayload]) {
            const attribution = parse(handoff)?.attribution
            expect(attribution?.firstTouch).toMatchObject({ utmSource: 'newsletter', utmCampaign: 'fall' })
            expect(attribution?.firstTouch.path).toBeUndefined()
            expect(attribution?.firstContentTouch).toBeUndefined()
            expect(JSON.stringify(attribution)).not.toContain(path)
        }
    })

    it('prefers the new path field, strips its query data, and rejects non-string paths', () => {
        const handoff = `pnutdl=1&at=${compactToken({
            p: '/en/content',
            u: '/en/deposit/from-coinbase?email=private@example.com#secret',
        })}`
        const attribution = parseDeferredPayload(handoff)?.attribution
        expect(attribution?.firstTouch.path).toBe('/en/deposit/from-coinbase')
        expect(JSON.stringify(attribution)).not.toMatch(/private|secret/)
        expect(parseLegacyDeferredPayload(handoff)?.attribution?.firstTouch.path).toBe('/en/content')
        expect(
            parseDeferredPayload(`pnutdl=1&at=${compactToken({ u: { email: 'private@example.com' } })}`)?.attribution
        ).toBeUndefined()
    })
})

describe('buildDeferredPayload / parseDeferredPayload round-trip', () => {
    it.each(['android', 'ios'] as const)(
        'omits ambient invitations and badges only for the explicit marketing option (%s)',
        (store) => {
            stashInvite('alice', EInviteType.DIRECT)
            saveToCookie('campaignTag', 'card-benefit')
            const regular = parseDeferredPayload(buildDeferredPayload('/home', undefined, store))
            expect(regular).toMatchObject({ invite: 'alice', badgeCampaigns: ['card-benefit'], dest: '/home' })

            const marketing = parseDeferredPayload(
                buildDeferredPayload('/home', undefined, store, { includeInviteAndBadgeContext: false })
            )
            expect(marketing?.dest).toBe('/home')
            expect(marketing?.invite).toBeUndefined()
            expect(marketing?.badgeCampaigns).toBeUndefined()
            expect(readInviteCode()).toBe('alice')
        }
    )

    it.each([
        ['android', '/en/deposit/from-usd-account'],
        ['ios', '/en/deposit/from-usd-account'],
        ['android', '/en/argentina'],
        ['ios', '/es-419/use-cases/remote-workers'],
    ] as const)('retains the first content landing through the actual %s store handoff: %s', async (store, path) => {
        window.history.replaceState({}, '', path)
        Object.defineProperty(document, 'referrer', { configurable: true, value: 'https://www.google.com/' })
        const web = captureSignupAttribution({ includeDocumentReferrer: true })!
        expect(web.firstContentTouch).toEqual(web.firstTouch)
        const payload = buildDeferredPayload('/home', undefined, store)
        const handoff =
            store === 'android'
                ? new URL(playStoreUrlWithReferrer(payload)).searchParams.get('referrer')!
                : clipboardHandoffString(payload)
        const parsed = parseDeferredPayload(handoff)!
        expect(parsed.attribution?.firstContentTouch).toEqual(web.firstContentTouch)
        expect(parsed.attribution?.journeyId).toBe(web.journeyId)

        clearCookies()
        process.env.NEXT_PUBLIC_CAPACITOR_BUILD = 'true'
        window.history.replaceState({}, '', '/setup')
        applyDeferredPayload(parsed)
        const registration = await ensureSignupAttributionForRegistration()
        expect(registration?.firstContentTouch).toEqual(web.firstContentTouch)
        expect(readSignupAttribution()?.firstTouch).toEqual(web.firstTouch)
    })

    it.each([
        ['/en/deposit/from-coinbase', true],
        ['/en/privacy', false],
        ['/careers', false],
        ['/', false],
    ] as const)(
        'decodes older deduplicated handoffs without inventing an administrative content touch: %s',
        (path, content) => {
            const occurredAt = new Date().toISOString()
            const token = btoa(
                JSON.stringify({
                    v: 1,
                    j: '33333333-3333-4333-8333-333333333333',
                    p: 'web',
                    f: { t: Date.parse(occurredAt), p: path },
                })
            )
                .replace(/\+/g, '-')
                .replace(/\//g, '_')
                .replace(/=+$/, '')
            const parsed = parseDeferredPayload(`pnutdl=1&at=${token}`)
            expect(parsed?.attribution?.firstTouch.path).toBe(path)
            expect(parsed?.attribution?.firstContentTouch?.path).toBe(content ? path : undefined)
        }
    )

    it('tags the Play referrer with plain utm fields, web campaign by default (TASK-23382)', () => {
        const payload = buildDeferredPayload('/home')
        const params = new URLSearchParams(payload)
        expect(params.get('utm_source')).toBe('peanut.me')
        expect(params.get('utm_campaign')).toBe('web')
        expect(params.has('utm_medium')).toBe(false)
        expect(playStoreUrlWithReferrer(payload)).toContain('&referrer=pnutdl%3D1%26')
        expect(playStoreUrlWithReferrer(payload)).toContain('utm_source%3Dpeanut.me%26utm_campaign%3Dweb')
        // the native parser only reads its own keys
        expect(parseDeferredPayload(payload)).toEqual({ dest: '/home' })
        // the iOS clipboard hand-off is a peanut.me url and stays untagged
        expect(buildDeferredPayload('/home', undefined, 'ios')).not.toContain('utm_')
    })

    it('carries the web session campaign and medium into the Play referrer', () => {
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            schemaVersion: '1',
            journeyId: '33333333-3333-4333-8333-333333333333',
            platform: 'web',
            analyticsState: 'enabled',
            captureMethod: 'browser',
            firstTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: 'google',
                utmMedium: 'cpc',
                utmCampaign: 'br-launch',
                path: '/pt-br/blog/guide',
            },
        })

        const params = new URLSearchParams(buildDeferredPayload('/home'))
        expect(params.get('utm_source')).toBe('peanut.me')
        expect(params.get('utm_medium')).toBe('cpc')
        expect(params.get('utm_campaign')).toBe('br-launch')
        expect([...params.keys()].filter((k) => !k.startsWith('utm_'))).toEqual(['pnutdl', 'at', 'dest'])
    })

    it('keeps the known campaign in the Play referrer when the last touch is referrer-only', () => {
        // first visit from the br-launch ad, then a return from an untagged
        // external site right before the Android install tap: the install is
        // still a br-launch install, not a `web` one.
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            schemaVersion: '1',
            journeyId: '44444444-4444-4444-8444-444444444444',
            platform: 'web',
            analyticsState: 'enabled',
            captureMethod: 'browser',
            firstTouch: {
                occurredAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
                utmSource: 'google',
                utmMedium: 'cpc',
                utmCampaign: 'br-launch',
                path: '/pt-br/blog/guide',
            },
            lastTouch: {
                occurredAt: new Date(Date.now() - 60 * 1000).toISOString(),
                referrerHost: 'news.example',
                path: '/',
            },
        })

        const params = new URLSearchParams(buildDeferredPayload('/home'))
        expect(params.get('utm_source')).toBe('peanut.me')
        expect(params.get('utm_medium')).toBe('cpc')
        expect(params.get('utm_campaign')).toBe('br-launch')
    })

    it('keeps a campaign held only by the content touch in the Play referrer', () => {
        // direct /home visit, then a tagged /content page, then a return from an
        // untagged external site: the campaign survives only as firstContentTouch.
        const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000).toISOString()
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            schemaVersion: '1',
            journeyId: '55555555-5555-4555-8555-555555555555',
            platform: 'web',
            analyticsState: 'enabled',
            captureMethod: 'browser',
            firstTouch: { occurredAt: minutesAgo(30), path: '/home' },
            firstContentTouch: {
                occurredAt: minutesAgo(20),
                utmSource: 'guide-template',
                utmMedium: 'content',
                utmCampaign: 'guide',
                path: '/content/guide',
            },
            lastTouch: { occurredAt: minutesAgo(1), referrerHost: 'news.example', path: '/' },
        })

        const params = new URLSearchParams(buildDeferredPayload('/home'))
        expect(params.get('utm_medium')).toBe('content')
        expect(params.get('utm_campaign')).toBe('guide')
    })

    it('never carries an ad click id inside dest, on either store (TASK-23382, decision 2)', () => {
        window.history.pushState(
            {},
            '',
            '/pt-br/?utm_source=google&utm_medium=cpc&utm_campaign=br&gclid=CLICK123&fbclid=FB456&TWCLID=TW789'
        )

        const android = buildDeferredPayload()
        expect(android).not.toContain('CLICK123')
        expect(android).not.toContain('FB456')
        expect(android).not.toContain('TW789')
        expect(android).not.toMatch(/gclid|fbclid|twclid/i)
        // the campaign fields on the landing url still ride; only the click ids go
        expect(parseDeferredPayload(android)).toEqual({
            lang: 'pt-br',
            dest: '/?utm_source=google&utm_medium=cpc&utm_campaign=br',
        })

        const ios = buildDeferredPayload(undefined, undefined, 'ios')
        expect(ios).not.toMatch(/CLICK123|FB456|TW789|gclid|fbclid|twclid/i)

        // an explicit dest is scrubbed the same way; a click-id-only query drops cleanly
        window.history.replaceState({}, '', '/')
        expect(parseDeferredPayload(buildDeferredPayload('/claim/abc?gclid=X#p=secret'))).toEqual({
            dest: '/claim/abc#p=secret',
        })
        expect(parseDeferredPayload(buildDeferredPayload('/home?gclid=X&ref=ok'))).toEqual({ dest: '/home?ref=ok' })
    })

    it('drops the plain utm fields after the attribution token and before referral identities', () => {
        stashInvite('alice', EInviteType.DIRECT)
        saveToCookie('campaignTag', 'nita')
        const payload = buildDeferredPayload('/' + 'x'.repeat(MAX_PLAY_REFERRER_LENGTH))

        expect(encodeURIComponent(payload).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
        expect(parseDeferredPayload(payload)).toEqual({ invite: 'alice', badgeCampaigns: ['nita'] })
        expect(payload).toContain('utm_campaign=web')

        // `pnutdl%3D1%26invite%3D` is 22 encoded characters: this invite fits alone
        // and leaves no room for `utm_source=peanut.me&utm_campaign=web`.
        const invite = 'x'.repeat(MAX_PLAY_REFERRER_LENGTH - 32)
        const squeezed = buildDeferredPayload('/home', invite)
        expect(encodeURIComponent(squeezed).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
        expect(squeezed).not.toContain('utm_')
        expect(parseDeferredPayload(squeezed)).toEqual({ invite })
    })

    it('uses a compact attribution token within Play referrer limits', () => {
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            schemaVersion: '1',
            journeyId: '33333333-3333-4333-8333-333333333333',
            platform: 'android',
            analyticsState: 'enabled',
            captureMethod: 'browser',
            firstTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: 'creator',
                utmMedium: 'social',
                utmCampaign: 'localized-landing-page',
                path: '/es-419/blog/creator-guide',
            },
        })

        const payload = buildDeferredPayload('/home')
        expect(payload).toContain('at=')
        expect(payload).not.toContain('attribution=')
        expect(encodeURIComponent(payload).length).toBeLessThanOrEqual(512)
        expect(parseDeferredPayload(payload)?.attribution).toMatchObject({
            journeyId: '33333333-3333-4333-8333-333333333333',
            firstTouch: { utmSource: 'creator', utmCampaign: 'localized-landing-page' },
        })
    })

    it('preserves the inviter when a maximum-size attribution cannot fit the Play referrer', () => {
        const maxTag = 'x'.repeat(128)
        stashInvite('alice', EInviteType.DIRECT)
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            schemaVersion: '1',
            journeyId: '33333333-3333-4333-8333-333333333333',
            platform: 'android',
            analyticsState: 'enabled',
            captureMethod: 'browser',
            firstTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: maxTag,
                utmMedium: maxTag,
                utmCampaign: maxTag,
                utmContent: maxTag,
                referrerHost: `${maxTag}.example`,
                path: `/en/blog/${maxTag}`,
            },
            lastTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: maxTag,
                utmMedium: maxTag,
                utmCampaign: maxTag,
                utmContent: maxTag,
                referrerHost: `${maxTag}.example`,
                path: `/en/blog/${maxTag}`,
            },
        })

        const payload = buildDeferredPayload('/home')
        expect(encodeURIComponent(payload).length).toBeLessThanOrEqual(512)
        expect(parseDeferredPayload(payload)).toMatchObject({ invite: 'alice' })
        expect(parseDeferredPayload(payload)?.attribution).toBeUndefined()
    })

    it('drops oversized attribution instead of aborting a direct Play handoff', () => {
        const maxTag = 'x'.repeat(128)
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            schemaVersion: '1',
            journeyId: '33333333-3333-4333-8333-333333333333',
            platform: 'android',
            analyticsState: 'enabled',
            captureMethod: 'browser',
            firstTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: maxTag,
                utmMedium: maxTag,
                utmCampaign: maxTag,
                utmContent: maxTag,
                referrerHost: `${maxTag}.example`,
                path: `/en/blog/${maxTag}`,
            },
            lastTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: maxTag,
                utmMedium: maxTag,
                utmCampaign: maxTag,
                utmContent: maxTag,
                referrerHost: `${maxTag}.example`,
                path: `/en/blog/${maxTag}`,
            },
        })

        const payload = buildDeferredPayload('/home')
        expect(encodeURIComponent(payload).length).toBeLessThanOrEqual(512)
        expect(parseDeferredPayload(payload)?.attribution).toBeUndefined()
        expect(playStoreUrlWithReferrer(payload)).toContain('&referrer=')
    })

    it.each([
        ['/en/blog/guide', '/en/blog/next'],
        ['/en/deposit/from-coinbase', '/en/argentina'],
    ])('keeps referral identities before oversized marketing attribution from %s', (firstPath, lastPath) => {
        const tag = 'x'.repeat(64)
        stashInvite('alice', EInviteType.DIRECT)
        saveToCookie('campaignTag', 'nita')
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            schemaVersion: '1',
            journeyId: '33333333-3333-4333-8333-333333333333',
            platform: 'web',
            analyticsState: 'enabled',
            captureMethod: 'browser',
            firstTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: tag,
                utmMedium: tag,
                utmCampaign: tag,
                utmContent: tag,
                path: firstPath,
            },
            lastTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: tag,
                utmMedium: tag,
                utmCampaign: tag,
                utmContent: tag,
                path: lastPath,
            },
        })

        const playPayload = buildDeferredPayload('/home', undefined, 'android')
        const iosPayload = buildDeferredPayload('/home', undefined, 'ios')
        expect(encodeURIComponent(playPayload).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
        expect(parseDeferredPayload(playPayload)?.badgeCampaigns).toEqual(['nita'])
        expect(parseLegacyDeferredPayload(playPayload)?.invite).toBe('alice')
        expect(parseLegacyDeferredPayload(playPayload)?.badgeCampaigns).toEqual(['nita'])
        expect(parseDeferredPayload(playPayload)?.attribution).toBeUndefined()
        expect(encodeURIComponent(iosPayload).length).toBeGreaterThan(MAX_PLAY_REFERRER_LENGTH)
        expect(parseDeferredPayload(iosPayload)?.badgeCampaigns).toEqual(['nita'])
        expect(parseDeferredPayload(iosPayload)?.attribution?.journeyId).toBe('33333333-3333-4333-8333-333333333333')
        expect(parseLegacyDeferredPayload(iosPayload)?.attribution?.journeyId).toBe(
            '33333333-3333-4333-8333-333333333333'
        )
        expect(parseDeferredPayload(iosPayload)?.attribution?.firstTouch.path).toBe(firstPath)
        expect(parseDeferredPayload(iosPayload)?.attribution?.lastTouch?.path).toBe(lastPath)
    })

    it('keeps the store handoff usable when even the inviter exceeds the Play limit', () => {
        window.history.replaceState({}, '', '/es-419/home')
        const payload = buildDeferredPayload('/home', 'x'.repeat(MAX_PLAY_REFERRER_LENGTH))

        expect(encodeURIComponent(payload).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
        expect(parseDeferredPayload(payload)).toEqual({})
        expect(playStoreUrlWithReferrer(payload)).toContain('&referrer=')
        expect(playStoreUrlWithReferrer('x'.repeat(MAX_PLAY_REFERRER_LENGTH + 1))).not.toContain('&referrer=')
    })

    it('trims a payload the Play referrer cannot hold instead of dropping the inviter and the badge campaign', () => {
        const tag = 'x'.repeat(128)
        stashInvite('alice', EInviteType.DIRECT)
        saveToCookie('campaignTag', 'nita')
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            schemaVersion: '1',
            journeyId: '33333333-3333-4333-8333-333333333333',
            platform: 'web',
            analyticsState: 'enabled',
            captureMethod: 'browser',
            firstTouch: { occurredAt: new Date().toISOString(), utmSource: 'meta', utmCampaign: 'launch' },
            lastTouch: { occurredAt: new Date().toISOString(), utmSource: tag, utmContent: tag, referrerHost: tag },
        })
        const referrerOf = (payload: string) => new URL(playStoreUrlWithReferrer(payload)).searchParams.get('referrer')!

        // the uncapped iOS hand-off, opened on Android
        const uncapped = referrerOf(buildDeferredPayload('/home', undefined, 'ios'))
        expect(encodeURIComponent(uncapped).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
        expect(parseDeferredPayload(uncapped)).toMatchObject({ invite: 'alice', badgeCampaigns: ['nita'] })

        // a tag we never write goes before anything the app reads
        const tagged = referrerOf(`pnutdl=1&invite=alice&dest=%2Fsend&utm_id=${'x'.repeat(MAX_PLAY_REFERRER_LENGTH)}`)
        expect(parseDeferredPayload(tagged)).toEqual({ invite: 'alice', dest: '/send' })
    })

    it.each([
        ['campaign=legacy', ['legacy']],
        ['campaign=first&campaign=second', ['first', 'second']],
        ['campaignTag=legacy', ['legacy']],
        ['campaign=legacy&badge_campaign=canonical', ['canonical']],
    ])('keeps the badge campaign of an older link (%s) when it trims the payload', (query, badgeCampaigns) => {
        const payload = `pnutdl=1&invite=alice&${query}&utm_id=${'x'.repeat(MAX_PLAY_REFERRER_LENGTH)}`
        const referrer = new URL(playStoreUrlWithReferrer(payload)).searchParams.get('referrer')!
        expect(encodeURIComponent(referrer).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
        expect(parseDeferredPayload(referrer)).toEqual({ invite: 'alice', badgeCampaigns })
    })

    it('round-trips a full payload including an encoded dest with query', () => {
        window.history.replaceState({}, '', '/es-419/some-page')
        stashInvite('abc123', EInviteType.DIRECT)
        saveToCookie('campaignTag', 'offramp')

        const payload = buildDeferredPayload('/claim/XYZ?t=1')
        expect(parseDeferredPayload(payload)).toEqual({
            lang: 'es-419',
            invite: 'abc123',
            badgeCampaigns: ['offramp'],
            dest: '/claim/XYZ?t=1',
        })
    })

    it('round-trips repeated badge campaign identities without comma encoding or case loss', () => {
        saveToCookie('campaignTag', ['Creator/Summer', 'Tag,With,Commas'])

        const payload = buildDeferredPayload('/home')
        const payloadParams = new URLSearchParams(payload)
        expect(payloadParams.getAll('badge_campaign')).toEqual(['Creator/Summer', 'Tag,With,Commas'])
        expect(payloadParams.has('campaign')).toBe(false)
        expect(parseDeferredPayload(payload)).toEqual({
            badgeCampaigns: ['Creator/Summer', 'Tag,With,Commas'],
            dest: '/home',
        })
    })

    it('accepts old deferred campaign payloads while preferring the canonical namespace', () => {
        expect(parseDeferredPayload('pnutdl=1&campaign=legacy-first&campaign=legacy-second')).toEqual({
            badgeCampaigns: ['legacy-first', 'legacy-second'],
        })
        expect(
            parseDeferredPayload(
                'pnutdl=1&utm_campaign=analytics&campaign=legacy&badge_campaign=canonical-first&badge_campaign=canonical-second'
            )
        ).toEqual({ badgeCampaigns: ['canonical-first', 'canonical-second'] })
    })

    it('ignores a bare historical UTM in an old deferred payload (TASK-21226)', () => {
        expect(parseDeferredPayload('pnutdl=1&utm_campaign=token-nation-2026')).toEqual({
            badgeCampaigns: undefined,
            dest: undefined,
            invite: undefined,
            lang: undefined,
        })
    })

    it('round-trips the maximum-length source-qualified UTM identity through install handoff', () => {
        const qualifiedUtmIdentity = `utm:${'x'.repeat(64)}`
        saveToCookie('campaignTag', qualifiedUtmIdentity)

        expect(parseDeferredPayload(buildDeferredPayload('/home'))).toEqual({
            badgeCampaigns: [qualifiedUtmIdentity],
            dest: '/home',
        })
    })

    it('invite argument overrides the stash (claim CTA knows the code before anything is stashed)', () => {
        stashInvite('cookiecode', EInviteType.DIRECT)
        expect(parseDeferredPayload(buildDeferredPayload('/home', 'sendercode'))).toEqual({
            invite: 'sendercode',
            dest: '/home',
        })
    })

    it('defaults dest to the current path + query and skips absent fields', () => {
        window.history.replaceState({}, '', '/claim/ABC?x=2')
        const parsed = parseDeferredPayload(buildDeferredPayload())
        expect(parsed).toEqual({ dest: '/claim/ABC?x=2' })
    })

    it('strips the locale prefix from the default dest but keeps it as lang', () => {
        window.history.replaceState({}, '', '/es-419/claim/ABC?x=2')
        expect(parseDeferredPayload(buildDeferredPayload())).toEqual({ lang: 'es-419', dest: '/claim/ABC?x=2' })
    })

    it.each([
        ['zh-CN', 'en', undefined],
        ['zh-Hans-HK', 'en', undefined],
        ['zh-Hant-HK', 'en', 'en'],
        ['en-US', 'en', 'en'],
        ['zh-CN', 'es-419', 'es-419'],
    ])('hands off %s visitors from /%s without mistaking a fallback for a language choice', (tag, segment, lang) => {
        const language = jest.spyOn(navigator, 'language', 'get').mockReturnValue(tag!)
        try {
            window.history.replaceState({}, '', `/${segment}/claim/ABC?x=2`)
            const payload = parseDeferredPayload(buildDeferredPayload())
            expect(payload?.lang).toBe(lang)
            expect(payload?.dest).toBe('/claim/ABC?x=2')
        } finally {
            language.mockRestore()
        }
    })

    it('carries an explicit English pick through the store on a Simplified Chinese browser', () => {
        const language = jest.spyOn(navigator, 'language', 'get').mockReturnValue('zh-CN')
        try {
            localStorage.setItem('app-locale-pick-pending', 'en')
            window.history.replaceState({}, '', '/en/claim/ABC')
            expect(parseDeferredPayload(buildDeferredPayload())).toEqual({ lang: 'en', dest: '/claim/ABC' })
        } finally {
            language.mockRestore()
        }
    })

    it('omits the default dest when the page url carries a claim secret (#p=)', () => {
        window.history.replaceState({}, '', '/claim?c=42161&i=99')
        window.location.hash = '#p=s3cr3t'
        expect(parseDeferredPayload(buildDeferredPayload())).toEqual({})
        // an explicit dest still rides — only the default is suppressed
        expect(parseDeferredPayload(buildDeferredPayload('/home'))).toEqual({ dest: '/home' })
        window.location.hash = ''
    })

    it('omits dest for the root path and non-locale first segments', () => {
        window.history.replaceState({}, '', '/')
        expect(parseDeferredPayload(buildDeferredPayload())).toEqual({})
    })

    it('survives the play referrer url-encoding hop', () => {
        window.history.replaceState({}, '', '/pt-br/blog')
        const payload = buildDeferredPayload('/claim/XYZ?t=1')
        const url = playStoreUrlWithReferrer(payload)
        // play hands the referrer back url-decoded exactly once
        const referrer = decodeURIComponent(url.split('&referrer=')[1])
        expect(parseDeferredPayload(referrer)).toEqual({ lang: 'pt-br', dest: '/claim/XYZ?t=1' })
    })

    it('parses the full clipboard hand-off url form, stamped with its issue time', () => {
        const handoff = clipboardHandoffString('pnutdl=1&invite=test&lang=es-419&dest=%2Fhome', 1_765_000_000_000)
        expect(handoff).toBe('https://peanut.me/?pnutdl=1&invite=test&lang=es-419&dest=%2Fhome&iat=1765000000')
        expect(parseDeferredPayload(handoff)).toEqual({ lang: 'es-419', invite: 'test', dest: '/home' })
    })
})

describe('androidClipboardHandoff', () => {
    it('carries only the marker and a valid inviter, short enough for Android to classify it as a url', () => {
        const longest = 'a'.repeat(64)
        const handoff = androidClipboardHandoff(`pnutdl=1&acq_invite=${longest}&dest=%2Fhome&at=xyz&lang=es-419`)
        expect(handoff).toBe(`pnutdl=1&acq_invite=${longest}`)
        // android 12+ classifies clip text of at most 400 characters (ClipboardService max_classification_length)
        expect(clipboardHandoffString(handoff!).length).toBeLessThanOrEqual(400)
        expect(androidClipboardHandoff('pnutdl=1&invite=Touched_Grass')).toBe('pnutdl=1&invite=touched_grass')
    })

    it('writes nothing without a valid inviter', () => {
        expect(androidClipboardHandoff('pnutdl=1&dest=%2Fhome')).toBeNull()
        expect(androidClipboardHandoff('pnutdl=1&invite=a%40b.com')).toBeNull()
        expect(androidClipboardHandoff('')).toBeNull()
    })

    it('copies the short hand-off with its issue time, and leaves the clipboard alone without an inviter', () => {
        const writeText = jest.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
        const userAgent = jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 14)')
        copyAndroidClipboardHandoff('pnutdl=1&dest=%2Fhome')
        expect(writeText).not.toHaveBeenCalled()

        copyAndroidClipboardHandoff('pnutdl=1&invite=alice&dest=%2Fhome')
        expect(writeText).toHaveBeenCalledWith(
            expect.stringMatching(/^https:\/\/peanut\.me\/\?pnutdl=1&invite=alice&iat=\d+$/)
        )
        userAgent.mockRestore()
    })

    it('leaves a desktop clipboard alone: the Play badge in the QR modal is not tapped on the phone that installs', () => {
        const writeText = jest.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
        const userAgent = jest
            .spyOn(navigator, 'userAgent', 'get')
            .mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0')
        copyAndroidClipboardHandoff('pnutdl=1&invite=alice')
        expect(writeText).not.toHaveBeenCalled()
        userAgent.mockRestore()
    })
})

describe('parseDeferredPayload rejection', () => {
    it('rejects the organic play referrer', () => {
        expect(parseDeferredPayload('utm_source=google-play&utm_medium=organic')).toBeNull()
    })

    it('rejects arbitrary clipboard content', () => {
        expect(parseDeferredPayload('hello world')).toBeNull()
        expect(parseDeferredPayload('https://peanut.me/?utm_source=x')).toBeNull()
        expect(parseDeferredPayload('')).toBeNull()
    })
})

describe('parseReferrerCampaign', () => {
    it("ignores Play's organic referrer and its (not set) placeholders", () => {
        expect(parseReferrerCampaign('utm_source=google-play&utm_medium=organic')).toBeNull()
        expect(parseReferrerCampaign('utm_source=Google-Play&utm_medium=Organic&utm_campaign=x')).toBeNull()
        expect(parseReferrerCampaign('utm_source=(not%20set)&utm_medium=(not%20set)')).toBeNull()
        expect(parseReferrerCampaign('utm_source=(not+set)&utm_medium=(not+set)&utm_campaign=(not+set)')).toBeNull()
        expect(parseReferrerCampaign('')).toBeNull()
    })

    it('turns a direct-to-store ad link into an android campaign journey', () => {
        const context = parseReferrerCampaign(
            'utm_source=twitter&utm_medium=cpm&utm_campaign=launch-films-ar&utm_content=direct-to-store'
        )
        expect(context).toMatchObject({
            schemaVersion: '1',
            platform: 'android',
            analyticsState: 'enabled',
            captureMethod: 'deferred_link',
            firstTouch: {
                utmSource: 'twitter',
                utmMedium: 'cpm',
                utmCampaign: 'launch-films-ar',
                utmContent: 'direct-to-store',
            },
        })
        expect(context?.journeyId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
        expect(context?.firstTouch.path).toBeUndefined()
        expect(context?.lastTouch).toBeUndefined()
    })

    it('keeps a google-play source that is not organic, and drops only the (not set) tags', () => {
        expect(
            parseReferrerCampaign('utm_source=google-play&utm_medium=(not%20set)&utm_campaign=promo')?.firstTouch
        ).toEqual(expect.objectContaining({ utmSource: 'google-play', utmCampaign: 'promo' }))
        expect(
            parseReferrerCampaign('utm_source=google-play&utm_medium=(not%20set)&utm_campaign=promo')?.firstTouch
                .utmMedium
        ).toBeUndefined()
    })

    it('reads only the utm tags and drops values that could identify a person', () => {
        const context = parseReferrerCampaign(
            'utm_source=someone%40example.com&utm_campaign=fall&invite=abc&lang=es-419&dest=%2Fhome&gclid=123'
        )
        expect(context?.firstTouch).toEqual({ occurredAt: expect.any(String), utmCampaign: 'fall' })
        expect(parseReferrerCampaign('utm_source=someone%40example.com')).toBeNull()
        expect(parseReferrerCampaign('invite=abc&dest=%2Fhome')).toBeNull()
    })

    it('leaves marked payloads to parseDeferredPayload', () => {
        expect(parseReferrerCampaign('pnutdl=1&utm_source=peanut.me&utm_campaign=web')).toBeNull()
    })
})

describe('applyDeferredPayload', () => {
    it('stashes the invite outside cookies and writes a 30-day campaign list', () => {
        applyDeferredPayload({ invite: 'abc', campaign: 'off' })
        expect(readInviteCode()).toBe('abc')
        expect(mockSaveToCookie).not.toHaveBeenCalledWith('inviteCode', expect.anything())
        expect(getPendingBadgeCampaigns()).toEqual(['off'])
        expect(mockSaveToCookie).toHaveBeenCalledWith('campaignTag', 'off', 30)
    })

    it('normalizes invite separately while preserving campaign spelling after outer trim', () => {
        applyDeferredPayload({ invite: ' @Alice ', campaign: ' OFFRAMP ' })
        expect(readInviteCode()).toBe('alice')
        expect(getPendingBadgeCampaigns()).toEqual(['OFFRAMP'])
        expect(mockSaveToCookie).toHaveBeenCalledWith('campaignTag', 'OFFRAMP', 30)
    })

    it('strips the marketing locale prefix from dest (native export has no /{locale} routes)', () => {
        expect(applyDeferredPayload({ dest: '/es-419/claim/XYZ?t=1' }).dest).toBe('/claim/XYZ?t=1')
        expect(applyDeferredPayload({ dest: '/pt-br/home' }).dest).toBe('/home')
        expect(applyDeferredPayload({ dest: '/claim/XYZ' }).dest).toBe('/claim/XYZ')
        // locale with only a query after it
        expect(applyDeferredPayload({ dest: '/pt-br?x=1' }).dest).toBe('/?x=1')
    })

    it('drops an unmappable dest instead of pushing it verbatim', () => {
        // stray % makes decodeURIComponent throw inside deepLinkToNativePath
        expect(applyDeferredPayload({ dest: '/send/50%' }).dest).toBeNull()
    })

    it('normalizes and persists supported locales under the app-locale key', async () => {
        expect(applyDeferredPayload({ lang: 'pt-br' }).locale).toBe('pt-BR')
        expect(applyDeferredPayload({ lang: 'es-ar' }).locale).toBe('es-AR')
        expect(applyDeferredPayload({ lang: 'es-AR' }).locale).toBe('es-AR')
        expect(applyDeferredPayload({ lang: 'es-MX' }).locale).toBe('es-419')
        expect(applyDeferredPayload({ lang: 'es-419' }).locale).toBe('es-419')
        expect(applyDeferredPayload({ lang: 'en' }).locale).toBe('en')
        expect(localStorage.getItem(APP_LOCALE_KEY)).toBe('en')
        // native persistence is fire-and-forget via @capacitor/preferences —
        // flush the dynamic-import microtask chain before asserting
        await new Promise((r) => setTimeout(r, 0))
        expect(preferencesSet).toHaveBeenCalledWith({ key: APP_LOCALE_KEY, value: 'en' })
    })

    it('a store hand-off never replaces an inviter from a link the person opened in the app', () => {
        stashInvite('dana', EInviteType.DIRECT, 'deep_link')
        applyDeferredPayload({ invite: 'rita' }, 'install_referrer')
        applyDeferredPayload({ invite: 'clara' }, 'clipboard')
        expect(readInviteCode()).toBe('dana')
        expect(readInviteSource()).toBe('deep_link')

        // a newer link the person opened still wins
        applyDeferredPayload({ invite: 'erin' })
        expect(readInviteCode()).toBe('erin')
        expect(readInviteSource()).toBe('deep_link')
    })

    it('a store hand-off replaces a stored inviter, and a malformed one keeps it', () => {
        stashInvite('stella', EInviteType.PAYMENT_LINK)
        applyDeferredPayload({ invite: 'alice@example.com' }, 'clipboard')
        expect(readInviteCode()).toBe('stella')
        expect(readInviteSource()).toBe('stored')

        applyDeferredPayload({ invite: 'Rita' }, 'install_referrer')
        expect(readInviteCode()).toBe('rita')
        expect(readInviteSource()).toBe('install_referrer')
    })

    it('returns null locale for unsupported languages and does not persist', () => {
        expect(applyDeferredPayload({ lang: 'fr' }).locale).toBeNull()
        expect(applyDeferredPayload({ lang: 'xx-yy' }).locale).toBeNull()
        expect(applyDeferredPayload({ lang: 'garbage' }).locale).toBeNull()
        expect(applyDeferredPayload({ lang: '   ' }).locale).toBeNull()
        expect(applyDeferredPayload({}).locale).toBeNull()
        expect(localStorage.getItem(APP_LOCALE_KEY)).toBeNull()
    })
})

describe('restoreDeferredContext', () => {
    it('restores the invite, campaign, locale and dest from the android referrer, once', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({
            referrer: 'pnutdl=1&lang=es-419&invite=abc&badge_campaign=off&dest=%2Fclaim%2FXYZ',
        })

        await expect(restoreDeferredContext()).resolves.toEqual({ dest: '/claim/XYZ', locale: 'es-419' })
        expect(readInviteCode()).toBe('abc')
        expect(getPendingBadgeCampaigns()).toEqual(['off'])
        expect(localStorage.getItem(APP_LOCALE_KEY)).toBe('es-419')

        // consumed: second call never touches the plugin again
        getReferrer.mockClear()
        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(getReferrer).not.toHaveBeenCalled()
    })

    it('does NOT consume on a transient android read failure — next launch retries', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        // timeout / SERVICE_UNAVAILABLE path: plugin resolves {referrer: null}
        getReferrer.mockResolvedValue({ referrer: null })

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(localStorage.getItem('deferredLinkConsumed')).toBeNull()

        // "next launch": the read now succeeds and the payload still lands
        getReferrer.mockResolvedValue({ referrer: 'pnutdl=1&dest=%2Fhome' })
        await expect(restoreDeferredContext()).resolves.toEqual({ dest: '/home', locale: null })
        expect(localStorage.getItem('deferredLinkConsumed')).toBe('1')
    })

    it('consumes even when nothing is found (organic install)', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'utm_source=google-play&utm_medium=organic' })

        await expect(restoreDeferredContext()).resolves.toBeNull()
        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(getReferrer).toHaveBeenCalledTimes(1)
    })

    it('rejects an off-origin dest', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: `pnutdl=1&dest=${encodeURIComponent('https://evil.com/x')}` })

        await expect(restoreDeferredContext()).resolves.toEqual({ dest: null, locale: null })
    })

    it('survives a missing plugin (older binary) without consuming — the retry is a single cheap no-op per launch', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockRejectedValue(new Error('"InstallReferrer" plugin is not implemented on android'))

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(localStorage.getItem('deferredLinkConsumed')).toBeNull()
    })

    it('iOS launch: checks metadata only, never reads the clipboard, and remembers the url for the invite step', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=test&dest=%2Fhome') })

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(clipboardRead).not.toHaveBeenCalled()
        expect(readInviteCode()).toBe('')
        expect(localStorage.getItem('deferredLinkConsumed')).toBe('1')
        expect(clipboardMayHoldHandoff()).toBe(true)

        // next launch: no clipboard access at all
        mockClipboardHasStrings.mockClear()
        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(mockClipboardHasStrings).not.toHaveBeenCalled()
        expect(clipboardRead).not.toHaveBeenCalled()
    })

    it('iOS: forgets the clipboard url after a day', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        await restoreDeferredContext()
        const now = Date.now()
        jest.spyOn(Date, 'now').mockReturnValue(now + CLIPBOARD_HANDOFF_TTL_MS + 1000)
        try {
            expect(clipboardMayHoldHandoff()).toBe(false)
        } finally {
            jest.restoreAllMocks()
        }
    })

    it('overlapping calls share one platform read', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'pnutdl=1&dest=%2Fhome' })

        const [a, b] = await Promise.all([restoreDeferredContext(), restoreDeferredContext()])
        expect(getReferrer).toHaveBeenCalledTimes(1)
        expect(a).toEqual(b)
    })

    it('skips the iOS clipboard read when the clipboard is empty', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(false)

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(mockClipboardHasStrings).toHaveBeenCalledTimes(1)
        expect(clipboardRead).not.toHaveBeenCalled()
        expect(localStorage.getItem('deferredLinkConsumed')).toBe('1')
        expect(clipboardMayHoldHandoff()).toBe(false)
    })

    it('never prompts for clipboard text that is not a probable web url', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(false)

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(clipboardRead).not.toHaveBeenCalled()
        expect(clipboardMayHoldHandoff()).toBe(false)
    })

    it('android: falls back to the clipboard hand-off when the Play referrer carries none, then clears it', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'utm_source=google-play&utm_medium=organic' })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=test&dest=%2Fhome') })
        clipboardWrite.mockResolvedValue(undefined)

        await expect(restoreDeferredContext()).resolves.toEqual({ dest: '/home', locale: null })
        expect(readInviteCode()).toBe('test')
        expect(readInviteSource()).toBe('clipboard')
        expect(clipboardWrite).toHaveBeenCalled()
        expect(localStorage.getItem('deferredLinkConsumed')).toBe('1')
        expect(posthogCapture).toHaveBeenCalledWith(
            'deferred_link_restored',
            expect.objectContaining({ channel: 'clipboard', outcome: 'restored', has_invite: true })
        )
    })

    it('restores a legacy badge code with an underscore from the Play referrer', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'pnutdl=1&invite=touched_grass' })

        await restoreDeferredContext()
        expect(readInviteCode()).toBe('touched_grass')
    })

    it('android: the clipboard hand-off keeps the campaign of the Play referrer and takes only the invite', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'utm_source=twitter&utm_medium=cpm&utm_campaign=launch-films-ar' })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({
            value: clipboardHandoffString(androidClipboardHandoff('pnutdl=1&invite=test')!),
        })

        await restoreDeferredContext()
        expect(readInviteCode()).toBe('test')
        expect(readSignupAttribution()?.firstTouch).toMatchObject({
            utmSource: 'twitter',
            utmMedium: 'cpm',
            utmCampaign: 'launch-films-ar',
        })
    })

    it('ios paste: rejects and clears a clipboard hand-off older than a day, so an earlier visit cannot credit its inviter', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        const issuedAt = Date.now() - CLIPBOARD_HANDOFF_TTL_MS - 1000
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=stale', issuedAt) })

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'no-invite' })
        expect(readInviteCode()).toBe('')
        expect(clipboardWrite).toHaveBeenCalledWith({ string: ' ' })
        expect(posthogCapture).toHaveBeenCalledWith('deferred_link_restored', {
            channel: 'clipboard',
            outcome: 'clipboard_rejected',
            paste_tap: true,
        })
    })

    it('ios paste: restores and clears a clipboard hand-off younger than a day', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        const issuedAt = Date.now() - CLIPBOARD_HANDOFF_TTL_MS + 60_000
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=fresh', issuedAt) })

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'found', inviter: 'fresh' })
        expect(readInviteCode()).toBe('fresh')
        expect(clipboardWrite).toHaveBeenCalledWith({ string: ' ' })
        expect(posthogCapture).toHaveBeenCalledWith(
            'deferred_link_restored',
            expect.objectContaining({ channel: 'clipboard', outcome: 'restored', paste_tap: true })
        )
    })

    it('ios paste: accepts a clipboard hand-off without an issue time, as older web pages wrote it', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: 'https://peanut.me/?pnutdl=1&invite=legacy' })

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'found', inviter: 'legacy' })
        expect(readInviteCode()).toBe('legacy')
    })

    // capacitor://localhost: WKWebView ignores cookie writes and reads ''.
    it('ios paste: keeps the badge campaign and registers the journey in an iOS WebView without cookies', async () => {
        Object.defineProperty(document, 'cookie', { configurable: true, get: () => '', set: () => {} })
        try {
            mockIsIOSNative.mockReturnValue(true)
            mockClipboardHasStrings.mockResolvedValue(true)
            mockClipboardHasProbableWebUrl.mockResolvedValue(true)
            const attribution = encodeURIComponent(
                JSON.stringify({
                    schemaVersion: '1',
                    journeyId: '44444444-4444-4444-8444-444444444444',
                    platform: 'web',
                    analyticsState: 'enabled',
                    captureMethod: 'browser',
                    firstTouch: { occurredAt: '2026-11-10T09:00:00.000Z', utmCampaign: 'nita' },
                })
            )
            clipboardRead.mockResolvedValue({
                value: `https://peanut.me/?pnutdl=1&invite=juanacervio&badge_campaign=nita&attribution=${attribution}&dest=%2Fsetup`,
            })
            clipboardWrite.mockResolvedValue(undefined)

            await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'found', inviter: 'juanacervio' })

            expect(getPendingBadgeCampaigns()).toEqual(['nita'])
            expect(posthogRegister).toHaveBeenCalledWith({
                signup_journey_id: '44444444-4444-4444-8444-444444444444',
                signup_platform: 'web',
                signup_attribution_capture_method: 'deferred_link',
            })
        } finally {
            delete (document as unknown as Record<string, unknown>).cookie
        }
    })

    it('android: a marked Play referrer wins and the clipboard is never read', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'pnutdl=1&invite=rita' })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: 'https://peanut.me/?pnutdl=1&invite=clara' })

        await restoreDeferredContext()
        expect(readInviteCode()).toBe('rita')
        expect(readInviteSource()).toBe('install_referrer')
        expect(mockClipboardHasStrings).not.toHaveBeenCalled()
        expect(clipboardRead).not.toHaveBeenCalled()
    })

    it('android: a transient referrer failure restores the clipboard hand-off and consumes', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: null })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=clara') })

        await restoreDeferredContext()
        expect(readInviteCode()).toBe('clara')
        expect(localStorage.getItem('deferredLinkConsumed')).toBe('1')
    })

    it('android: a referrer that keeps reading null retries every launch, but the clipboard is read only once', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: null })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: 'https://example.com/unrelated' })

        await expect(restoreDeferredContext()).resolves.toBeNull()
        // a later launch: the clipboard now holds a hand-off from a profile this person opened after sign-up
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=bob') })
        await expect(restoreDeferredContext()).resolves.toBeNull()

        expect(getReferrer).toHaveBeenCalledTimes(2)
        expect(localStorage.getItem('deferredLinkConsumed')).toBeNull()
        expect(clipboardRead).toHaveBeenCalledTimes(1)
        expect(readInviteCode()).toBe('')
        // the one read raised the paste notice, so it is counted although the referrer keeps the one-shot open
        // referrer_pending lets the dashboard drop this miss when a later launch's referrer resolves
        expect(posthogCapture.mock.calls.filter((c) => c[0] === 'deferred_link_restored').map((c) => c[1])).toEqual([
            { channel: 'clipboard', outcome: 'clipboard_not_ours', referrer_pending: true },
        ])
    })

    it('android: a clipboard check without input focus keeps the clipboard open, so a later launch reads the hand-off once', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: null })
        // android returns no clip description while the app lacks input focus
        mockClipboardHasStrings.mockResolvedValue(false)
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=clara') })

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(clipboardRead).not.toHaveBeenCalled()

        // a later launch with focus
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        await restoreDeferredContext()
        expect(readInviteCode()).toBe('clara')

        // the hand-off is read once: the real read closed the clipboard one-shot
        localStorage.removeItem('deferredLinkConsumed')
        await restoreDeferredContext()
        expect(clipboardRead).toHaveBeenCalledTimes(1)
    })

    it('android: a signed-in launch never reads the clipboard while the referrer reads null', async () => {
        // an account made before this build, on a device whose referrer stays null
        mockIsAndroidNative.mockReturnValue(true)
        mockHasNativeSession.mockResolvedValue(true)
        getReferrer.mockResolvedValue({ referrer: null })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({
            value: clipboardHandoffString(androidClipboardHandoff('pnutdl=1&invite=clara')!),
        })

        await expect(restoreDeferredContext()).resolves.toBeNull()

        expect(clipboardRead).not.toHaveBeenCalled()
        expect(readInviteCode()).toBe('')
        expect(posthogCapture).not.toHaveBeenCalled()
    })

    describe('android: an unmarked referrer with a clipboard check that missed for lack of input focus', () => {
        const restoreEvents = () =>
            posthogCapture.mock.calls.filter((c) => c[0] === 'deferred_link_restored').map((c) => c[1])
        const firstLaunchWithoutFocus = async (referrer: string) => {
            mockIsAndroidNative.mockReturnValue(true)
            getReferrer.mockResolvedValue({ referrer })
            mockClipboardHasStrings.mockResolvedValue(false)
            clipboardRead.mockResolvedValue({
                value: clipboardHandoffString(androidClipboardHandoff('pnutdl=1&invite=clara')!),
            })
            await expect(restoreDeferredContext()).resolves.toBeNull()
            expect(clipboardRead).not.toHaveBeenCalled()
            mockClipboardHasStrings.mockResolvedValue(true)
            mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        }
        afterEach(() => jest.useRealTimers())

        it('reads the hand-off once on a focused launch within a day, and reports the referrer once', async () => {
            await firstLaunchWithoutFocus('utm_source=google-play&utm_medium=organic')

            await restoreDeferredContext()
            expect(readInviteCode()).toBe('clara')
            expect(readInviteSource()).toBe('clipboard')

            await restoreDeferredContext()
            expect(getReferrer).toHaveBeenCalledTimes(1)
            expect(clipboardRead).toHaveBeenCalledTimes(1)
            expect(restoreEvents()).toEqual([
                { channel: 'referrer', outcome: 'marker_missing' },
                expect.objectContaining({ channel: 'clipboard', outcome: 'restored', clipboard_retry: true }),
            ])
        })

        it('keeps the campaign the referrer restored and adds only the inviter', async () => {
            await firstLaunchWithoutFocus('utm_source=twitter&utm_medium=cpm&utm_campaign=launch-films-ar')

            await restoreDeferredContext()
            expect(readInviteCode()).toBe('clara')
            expect(readSignupAttribution()?.firstTouch).toMatchObject({ utmCampaign: 'launch-films-ar' })
            expect(restoreEvents().map((e) => e.outcome)).toEqual(['utm_referrer', 'restored'])
        })

        it('reports a retry that reads text not ours once, and never reads the clipboard again', async () => {
            await firstLaunchWithoutFocus('utm_source=google-play&utm_medium=organic')
            clipboardRead.mockResolvedValue({ value: 'https://example.com/unrelated' })

            await restoreDeferredContext()
            clipboardRead.mockResolvedValue({
                value: clipboardHandoffString(androidClipboardHandoff('pnutdl=1&invite=clara')!),
            })
            await restoreDeferredContext()

            expect(clipboardRead).toHaveBeenCalledTimes(1)
            expect(readInviteCode()).toBe('')
            expect(restoreEvents()).toEqual([
                { channel: 'referrer', outcome: 'marker_missing' },
                { channel: 'clipboard', outcome: 'clipboard_not_ours', clipboard_retry: true },
            ])
        })

        it('reads nothing after sign-up, even signed out, so a friend copied later is never credited', async () => {
            await firstLaunchWithoutFocus('utm_source=google-play&utm_medium=organic')
            closeAndroidClipboardHandoff()

            await expect(restoreDeferredContext()).resolves.toBeNull()

            expect(clipboardRead).not.toHaveBeenCalled()
            expect(readInviteCode()).toBe('')
            expect(restoreEvents()).toEqual([{ channel: 'referrer', outcome: 'marker_missing' }])
        })

        it('reads nothing while an account is signed in', async () => {
            await firstLaunchWithoutFocus('utm_source=google-play&utm_medium=organic')
            mockHasNativeSession.mockResolvedValue(true)

            await expect(restoreDeferredContext()).resolves.toBeNull()

            expect(clipboardRead).not.toHaveBeenCalled()
            expect(readInviteCode()).toBe('')
            expect(restoreEvents()).toHaveLength(1)
        })

        it('stops checking the clipboard a day after the first launch', async () => {
            jest.useFakeTimers({ now: Date.now(), doNotFake: ['nextTick', 'setImmediate'] })
            await firstLaunchWithoutFocus('utm_source=google-play&utm_medium=organic')
            mockClipboardHasStrings.mockClear()

            jest.setSystemTime(Date.now() + CLIPBOARD_HANDOFF_TTL_MS + 1000)
            await expect(restoreDeferredContext()).resolves.toBeNull()

            expect(mockClipboardHasStrings).not.toHaveBeenCalled()
            expect(clipboardRead).not.toHaveBeenCalled()
            expect(restoreEvents()).toHaveLength(1)
        })
    })

    it('android: rejects a clipboard hand-off without an issue time, since every android hand-off carries one', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'utm_source=google-play&utm_medium=organic' })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: 'https://peanut.me/?pnutdl=1&invite=mallory' })

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(readInviteCode()).toBe('')
        expect(posthogCapture).toHaveBeenCalledWith('deferred_link_restored', {
            channel: 'clipboard',
            outcome: 'clipboard_rejected',
        })
    })

    it('android: reports a hand-off older than a day as clipboard_rejected and clears it, apart from clipboard text that is not ours', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: null })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        const issuedAt = Date.now() - CLIPBOARD_HANDOFF_TTL_MS - 1000
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=late', issuedAt) })

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(readInviteCode()).toBe('')
        expect(clipboardWrite).toHaveBeenCalledWith({ string: ' ' })
        expect(posthogCapture).toHaveBeenCalledWith('deferred_link_restored', {
            channel: 'clipboard',
            outcome: 'clipboard_rejected',
            referrer_pending: true,
        })
    })

    it('android: rejects a clipboard hand-off issued in the future beyond the clock skew, and accepts one within it', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: null })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({
            value: clipboardHandoffString(
                'pnutdl=1&invite=mallory',
                Date.now() + CLIPBOARD_HANDOFF_CLOCK_SKEW_MS + 60_000
            ),
        })

        await restoreDeferredContext()
        expect(readInviteCode()).toBe('')
        expect(posthogCapture).toHaveBeenCalledWith('deferred_link_restored', {
            channel: 'clipboard',
            outcome: 'clipboard_rejected',
            referrer_pending: true,
        })

        localStorage.clear()
        clipboardRead.mockResolvedValue({
            value: clipboardHandoffString(
                'pnutdl=1&invite=clara',
                Date.now() + CLIPBOARD_HANDOFF_CLOCK_SKEW_MS - 60_000
            ),
        })
        await restoreDeferredContext()
        expect(readInviteCode()).toBe('clara')
    })

    it('android: an organic install with no clipboard url is reported as the referrer it had', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'utm_source=google-play&utm_medium=organic' })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(false)

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(clipboardRead).not.toHaveBeenCalled()
        expect(posthogCapture).toHaveBeenCalledWith('deferred_link_restored', {
            channel: 'referrer',
            outcome: 'marker_missing',
        })
    })
})

// iOS reads the hand-off only after the person taps paste on the invite step, so the system paste alert follows a tap.
describe('pasteClipboardHandoff', () => {
    const launchWithUrl = async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        await restoreDeferredContext()
        posthogCapture.mockClear()
    }

    it('applies our payload like the launch restore did: inviter, attribution and locale, then clears the clipboard', async () => {
        await launchWithUrl()
        clipboardRead.mockResolvedValue({
            value: clipboardHandoffString(
                `pnutdl=1&lang=pt-BR&invite=mike&dest=%2Fhome&attribution=${encodeURIComponent(
                    JSON.stringify({
                        schemaVersion: '1',
                        journeyId: '44444444-4444-4444-8444-444444444444',
                        platform: 'ios',
                        analyticsState: 'enabled',
                        captureMethod: 'browser',
                        firstTouch: { occurredAt: '2026-12-01T09:00:00.000Z', utmSource: 'friend' },
                    })
                )}`
            ),
        })
        clipboardWrite.mockResolvedValue(undefined)

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'found', inviter: 'mike' })
        expect(readInviteCode()).toBe('mike')
        expect(readInviteIntent()).toBe('explicit')
        expect(readInviteSource()).toBe('clipboard')
        expect(readSignupAttribution()?.journeyId).toBe('44444444-4444-4444-8444-444444444444')
        expect(localStorage.getItem(APP_LOCALE_KEY)).toBe('pt-BR')
        expect(clipboardWrite).toHaveBeenCalledWith({ string: ' ' })
        // the clipboard is cleared, so the step stops offering a paste
        expect(clipboardMayHoldHandoff()).toBe(false)
        expect(posthogCapture).toHaveBeenCalledWith('deferred_link_restored', {
            channel: 'clipboard',
            outcome: 'restored',
            paste_tap: true,
            has_dest: true,
            has_locale: true,
            has_invite: true,
            has_campaign: false,
            has_attribution: true,
        })
        expect(JSON.stringify(posthogCapture.mock.calls)).not.toContain('mike')
    })

    it('reports a declined paste alert and changes nothing, so the person can tap again', async () => {
        await launchWithUrl()
        clipboardRead.mockRejectedValue(new Error('user declined'))

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'declined' })
        expect(readInviteCode()).toBe('')
        expect(clipboardWrite).not.toHaveBeenCalled()
        expect(clipboardMayHoldHandoff()).toBe(true)
        expect(posthogCapture).toHaveBeenCalledWith('deferred_link_restored', {
            channel: 'clipboard',
            outcome: 'clipboard_unavailable',
            paste_tap: true,
        })
    })

    it('reports a url that is not our hand-off and leaves the clipboard alone', async () => {
        await launchWithUrl()
        clipboardRead.mockResolvedValue({ value: 'https://example.com/some-article' })

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'no-invite' })
        expect(readInviteCode()).toBe('')
        expect(clipboardWrite).not.toHaveBeenCalled()
        expect(clipboardMayHoldHandoff()).toBe(true)
        expect(posthogCapture).toHaveBeenCalledWith('deferred_link_restored', {
            channel: 'clipboard',
            outcome: 'marker_missing',
            paste_tap: true,
        })
    })

    it('treats our hand-off without an inviter as no invite', async () => {
        await launchWithUrl()
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&dest=%2Fhome') })

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'no-invite' })
        expect(readInviteCode()).toBe('')
    })

    it('forgets the url after a stale hand-off, which the read cleared, so the step stops offering a paste', async () => {
        await launchWithUrl()
        const issuedAt = Date.now() - CLIPBOARD_HANDOFF_TTL_MS - 1000
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&invite=stale', issuedAt) })

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'no-invite' })
        expect(clipboardWrite).toHaveBeenCalledWith({ string: ' ' })
        expect(clipboardMayHoldHandoff()).toBe(false)
    })

    it('fills a passive inviter the stash took', async () => {
        await launchWithUrl()
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&acq_invite=alice') })

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'found', inviter: 'alice' })
        expect(readInviteIntent()).toBe('acquisition')
    })

    it('does not fill an older stash when the stash refused the passive inviter', async () => {
        stashInvite('bobby', EInviteType.DIRECT, 'deep_link')
        await launchWithUrl()
        clipboardRead.mockResolvedValue({ value: clipboardHandoffString('pnutdl=1&acq_invite=alice') })

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'no-invite' })
        expect(readInviteCode()).toBe('bobby')
    })
})

// The point of these: an empty clipboard and a declined paste prompt both yield
// no payload, so without distinct outcomes a hand-off that never works is
// indistinguishable from one nobody used.
describe('restore telemetry', () => {
    const lastRestoreEvent = () =>
        posthogCapture.mock.calls.filter((c) => c[0] === 'deferred_link_restored').at(-1)?.[1]

    it('reports a successful restore with which fields came back, and no payload content', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'pnutdl=1&lang=pt-BR&invite=abc&dest=%2Fhome' })

        await restoreDeferredContext()

        expect(lastRestoreEvent()).toEqual({
            channel: 'referrer',
            outcome: 'restored',
            has_dest: true,
            has_locale: true,
            has_invite: true,
            has_campaign: false,
        })
        // the inviter and destination must never reach analytics
        expect(JSON.stringify(posthogCapture.mock.calls)).not.toContain('abc')
        expect(JSON.stringify(posthogCapture.mock.calls)).not.toContain('/home')
    })

    it('restores attribution and registers only the durable journey identity', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({
            referrer: `pnutdl=1&attribution=${encodeURIComponent(
                JSON.stringify({
                    schemaVersion: '1',
                    journeyId: '33333333-3333-4333-8333-333333333333',
                    platform: 'android',
                    analyticsState: 'enabled',
                    captureMethod: 'browser',
                    firstTouch: {
                        occurredAt: '2026-09-10T09:00:00.000Z',
                        utmSource: 'creator',
                        utmCampaign: 'summer',
                        path: '/blog/how-it-works',
                    },
                })
            )}&dest=%2Fhome`,
        })

        await restoreDeferredContext()

        expect(posthogRegister).toHaveBeenCalledWith({
            signup_journey_id: '33333333-3333-4333-8333-333333333333',
            signup_platform: 'android',
            signup_attribution_capture_method: 'deferred_link',
        })
        expect(JSON.stringify(posthogCapture.mock.calls)).not.toContain('creator')
        expect(JSON.stringify(posthogCapture.mock.calls)).not.toContain('/home')
    })

    it('separates an organic iOS install from one with a url waiting, and never reports a paste failure at launch', async () => {
        // organic iOS install: nothing url-like on the clipboard
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(false)
        await restoreDeferredContext()
        expect(lastRestoreEvent()).toEqual({ channel: 'clipboard', outcome: 'no_handoff' })

        posthogCapture.mockClear()
        localStorage.clear()
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockRejectedValue(new Error('user declined'))

        await restoreDeferredContext()
        // one event per install still, for the first-open count; the paste outcome comes from the tap
        expect(posthogCapture.mock.calls.filter((c) => c[0] === 'deferred_link_restored')).toHaveLength(1)
        expect(lastRestoreEvent()).toEqual({ channel: 'clipboard', outcome: 'clipboard_url_present' })
    })

    it('does not count a transient android referrer failure, and keeps the one-shot for the next launch', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: null })
        await restoreDeferredContext()
        expect(lastRestoreEvent()).toBeUndefined()

        // the read stayed unconsumed, so the next launch retries and can still restore
        getReferrer.mockResolvedValue({ referrer: 'pnutdl=1&dest=%2Fhome' })
        await restoreDeferredContext()
        expect(lastRestoreEvent()).toMatchObject({ channel: 'referrer', outcome: 'restored' })
    })

    it('reports a present-but-unmarked referrer as marker_missing, not no_handoff', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'utm_source=google-play&utm_medium=organic' })

        await restoreDeferredContext()
        expect(lastRestoreEvent()).toEqual({ channel: 'referrer', outcome: 'marker_missing' })
        expect(readSignupAttribution()).toBeNull()
        expect(posthogRegister).not.toHaveBeenCalled()
    })

    it('reports an android clipboard read that found no hand-off as clipboard_not_ours, so the paste notice rate is countable', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'utm_source=google-play&utm_medium=organic' })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: 'https://example.com/unrelated' })

        await restoreDeferredContext()
        expect(lastRestoreEvent()).toEqual({ channel: 'clipboard', outcome: 'clipboard_not_ours' })
    })

    it('reports the clipboard outcome of a play campaign install too, since ad installs raise the paste notice as well', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'utm_source=twitter&utm_medium=cpm&utm_campaign=launch-films-ar' })
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: 'https://example.com/unrelated' })

        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(posthogCapture.mock.calls.filter((c) => c[0] === 'deferred_link_restored').map((c) => c[1])).toEqual([
            { channel: 'clipboard', outcome: 'clipboard_not_ours' },
            expect.objectContaining({
                channel: 'referrer',
                outcome: 'utm_referrer',
                referrer_utm_campaign: 'launch-films-ar',
            }),
        ])
    })

    it('restores the campaign of an unmarked UTM referrer as signup attribution, and nothing else', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({
            referrer:
                'utm_source=twitter&utm_medium=cpm&utm_campaign=launch-films-ar&invite=abc&lang=es-419&badge_campaign=off&dest=%2Fclaim%2FXYZ',
        })

        await expect(restoreDeferredContext()).resolves.toBeNull()

        const attribution = readSignupAttribution()
        expect(attribution).toMatchObject({
            platform: 'android',
            captureMethod: 'deferred_link',
            firstTouch: { utmSource: 'twitter', utmMedium: 'cpm', utmCampaign: 'launch-films-ar' },
        })
        expect(lastRestoreEvent()).toEqual({
            channel: 'referrer',
            outcome: 'utm_referrer',
            has_attribution: true,
            referrer_utm_source: 'twitter',
            referrer_utm_medium: 'cpm',
            referrer_utm_campaign: 'launch-films-ar',
        })
        expect(posthogRegister).toHaveBeenCalledWith({
            signup_journey_id: attribution?.journeyId,
            signup_platform: 'android',
            signup_attribution_capture_method: 'deferred_link',
        })
        // an unmarked referrer is not our hand-off: no invite, locale, badge campaign or dest
        expect(readInviteCode()).toBe('')
        expect(document.cookie).not.toContain('campaignTag=')
        expect(localStorage.getItem(APP_LOCALE_KEY)).toBeNull()
        expect(JSON.stringify(posthogCapture.mock.calls)).not.toContain('abc')
        expect(JSON.stringify(posthogCapture.mock.calls)).not.toContain('XYZ')

        // the registration header carries the campaign to the API
        await expect(ensureSignupAttributionForRegistration()).resolves.toMatchObject({
            journeyId: attribution?.journeyId,
            captureMethod: 'deferred_link',
            firstTouch: { utmCampaign: 'launch-films-ar' },
        })

        getReferrer.mockClear()
        await expect(restoreDeferredContext()).resolves.toBeNull()
        expect(getReferrer).not.toHaveBeenCalled()
    })

    it('stores nothing from a UTM referrer when analytics is declined', async () => {
        const env = { ...process.env }
        Object.assign(process.env, {
            NODE_ENV: 'production',
            NEXT_PUBLIC_POSTHOG_KEY: 'phc_test',
            NEXT_PUBLIC_VERCEL_ENV: 'production',
        })
        posthogOptedOut.mockReturnValue(true)
        try {
            mockIsAndroidNative.mockReturnValue(true)
            getReferrer.mockResolvedValue({
                referrer: 'utm_source=twitter&utm_medium=cpm&utm_campaign=launch-films-ar',
            })

            await expect(restoreDeferredContext()).resolves.toBeNull()

            expect(document.cookie).not.toContain(SIGNUP_ATTRIBUTION_COOKIE)
            expect(preferencesSet).not.toHaveBeenCalled()
            expect(posthogRegister).not.toHaveBeenCalled()
            expect(lastRestoreEvent()).toMatchObject({ outcome: 'utm_referrer', has_attribution: false })
            expect(localStorage.getItem('deferredLinkConsumed')).toBe('1')
        } finally {
            process.env = env
            posthogOptedOut.mockReturnValue(false)
        }
    })

    it('ignores the plain utm fields of a marked payload', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'pnutdl=1&dest=%2Fhome&utm_source=peanut.me&utm_campaign=web' })

        await expect(restoreDeferredContext()).resolves.toEqual({ dest: '/home', locale: null })
        expect(lastRestoreEvent()).toMatchObject({ channel: 'referrer', outcome: 'restored' })
        expect(readSignupAttribution()).toBeNull()
    })

    it('never reads attribution from an unmarked iOS clipboard url', async () => {
        mockIsIOSNative.mockReturnValue(true)
        mockClipboardHasStrings.mockResolvedValue(true)
        mockClipboardHasProbableWebUrl.mockResolvedValue(true)
        clipboardRead.mockResolvedValue({ value: 'https://peanut.me/?utm_source=twitter&utm_campaign=launch' })

        await expect(pasteClipboardHandoff()).resolves.toEqual({ outcome: 'no-invite' })
        expect(lastRestoreEvent()).toEqual({ channel: 'clipboard', outcome: 'marker_missing', paste_tap: true })
        expect(readSignupAttribution()).toBeNull()
    })

    it('does not lose the restored context when posthog throws', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'pnutdl=1&dest=%2Fhome' })
        posthogCapture.mockImplementation(() => {
            throw new Error('posthog not initialised')
        })

        await expect(restoreDeferredContext()).resolves.toEqual({ dest: '/home', locale: null })
    })
})

// The web visitor's anonymous distinct id rides the hand-off and lands on the
// app's events as a property. Never an alias: the referrer and the clipboard
// can carry an id somebody else chose, and an alias would merge two people.
describe('web visitor identity hand-off', () => {
    const WEB_ID = '0192f3a4-5b6c-7d8e-9f01-23456789abcd'
    const APP_ID = '0192f3a4-0000-7000-8000-000000000001'

    beforeEach(() => {
        posthogDistinctId.mockReturnValue(WEB_ID)
        posthogIsIdentified.mockReturnValue(false)
    })
    afterEach(() => {
        posthogDistinctId.mockReset()
        posthogIsIdentified.mockReset()
    })

    it('carries the anonymous web distinct id on both stores', () => {
        expect(parseDeferredPayload(buildDeferredPayload('/home'))?.webDistinctId).toBe(WEB_ID)
        expect(parseDeferredPayload(buildDeferredPayload('/home', undefined, 'ios'))?.webDistinctId).toBe(WEB_ID)
    })

    it('never carries a signed-in user id or a non-UUID distinct id', () => {
        posthogIsIdentified.mockReturnValue(true)
        expect(buildDeferredPayload('/home')).not.toContain('wid=')

        posthogIsIdentified.mockReturnValue(false)
        posthogDistinctId.mockReturnValue('user@example.test')
        expect(buildDeferredPayload('/home')).not.toContain('wid=')
    })

    it('rejects a tampered web id on parse', () => {
        expect(parseDeferredPayload('pnutdl=1&wid=alice%40example.test')?.webDistinctId).toBeUndefined()
    })

    it('drops the web id after dest and before attribution when the Play referrer is full', () => {
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            schemaVersion: '1',
            journeyId: '33333333-3333-4333-8333-333333333333',
            platform: 'android',
            analyticsState: 'enabled',
            captureMethod: 'browser',
            firstTouch: { occurredAt: new Date().toISOString(), utmSource: 'creator', utmCampaign: 'summer' },
        })
        const roomy = parseDeferredPayload(buildDeferredPayload('/home'))
        expect(roomy).toMatchObject({ webDistinctId: WEB_ID, dest: '/home' })
        expect(roomy?.attribution).toBeDefined()

        // size an invite that leaves room for the attribution token, but not the web id too
        posthogIsIdentified.mockReturnValue(true)
        const withoutId = encodeURIComponent(buildDeferredPayload('/', 'y')).length
        posthogIsIdentified.mockReturnValue(false)
        const invite = 'y'.repeat(MAX_PLAY_REFERRER_LENGTH - withoutId - 5)
        const squeezed = buildDeferredPayload('/', invite)
        expect(encodeURIComponent(squeezed).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
        const parsed = parseDeferredPayload(squeezed)
        expect(parsed?.webDistinctId).toBeUndefined()
        expect(parsed?.attribution).toBeDefined()
        expect(parsed?.invite).toBe(invite)
    })

    it('records the web id as a property on the first open, and never aliases', async () => {
        posthogDistinctId.mockReturnValue(APP_ID)
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: `pnutdl=1&dest=%2Fhome&wid=${WEB_ID}` })

        await expect(restoreDeferredContext()).resolves.toEqual({ dest: '/home', locale: null })

        const restored = posthogCapture.mock.calls.filter((c) => c[0] === 'deferred_link_restored').at(-1)?.[1]
        expect(restored).toMatchObject({ outcome: 'restored', web_distinct_id: WEB_ID })
        // every later event of this install, $identify included, carries it too
        expect(posthogRegisterOnce).toHaveBeenCalledWith({ web_distinct_id: WEB_ID })
        expect(posthogAlias).not.toHaveBeenCalled()
    })

    it('keeps the restore working when PostHog cannot register the web id', async () => {
        posthogDistinctId.mockReturnValue(APP_ID)
        posthogRegisterOnce.mockImplementationOnce(() => {
            throw new Error('posthog not initialised')
        })
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: `pnutdl=1&dest=%2Fhome&wid=${WEB_ID}` })

        await expect(restoreDeferredContext()).resolves.toEqual({ dest: '/home', locale: null })
    })

    it('records no web id for an install without one', async () => {
        mockIsAndroidNative.mockReturnValue(true)
        getReferrer.mockResolvedValue({ referrer: 'pnutdl=1&dest=%2Fhome' })

        await restoreDeferredContext()
        const restored = posthogCapture.mock.calls.filter((c) => c[0] === 'deferred_link_restored').at(-1)?.[1]
        expect(restored).not.toHaveProperty('web_distinct_id')
        expect(posthogRegisterOnce).not.toHaveBeenCalled()
        expect(posthogAlias).not.toHaveBeenCalled()
    })
})

// A /go opening stashes a passive inviter and may carry a strict-consent journey.
describe('tracked-link handoff', () => {
    const WEB_ID = '44444444-4444-4444-8444-444444444444'
    const savedKey = process.env.NEXT_PUBLIC_POSTHOG_KEY
    const journey = {
        schemaVersion: '1',
        journeyId: '33333333-3333-4333-8333-333333333333',
        platform: 'web',
        analyticsState: 'enabled',
        captureMethod: 'browser',
        firstTouch: { occurredAt: new Date().toISOString() },
    }
    const deny = (condition: 'dnt' | 'gpc' | 'declined') => {
        if (condition === 'dnt') Object.defineProperty(navigator, 'doNotTrack', { configurable: true, value: '1' })
        if (condition === 'gpc')
            Object.defineProperty(navigator, 'globalPrivacyControl', { configurable: true, value: true })
        if (condition === 'declined') localStorage.setItem('__ph_opt_in_out_phc_tracked', '0')
    }
    beforeEach(() => {
        process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_tracked'
        posthogDistinctId.mockReturnValue(WEB_ID)
        posthogIsIdentified.mockReturnValue(false)
    })
    afterEach(() => {
        Reflect.deleteProperty(navigator, 'doNotTrack')
        Reflect.deleteProperty(navigator, 'globalPrivacyControl')
        posthogDistinctId.mockReset()
        posthogIsIdentified.mockReset()
        if (savedKey === undefined) delete process.env.NEXT_PUBLIC_POSTHOG_KEY
        else process.env.NEXT_PUBLIC_POSTHOG_KEY = savedKey
    })

    it.each(['android', 'ios'] as const)(
        'carries a passive inviter as acq_invite, which installed apps never accept (%s)',
        (store) => {
            stashAcquisitionInvite('alice')
            const encoded = buildDeferredPayload('/home', undefined, store, { trackedLink: 'alice' })
            expect(new URLSearchParams(encoded).has('invite')).toBe(false)
            expect(parseLegacyDeferredPayload(encoded)?.invite).toBeUndefined()
            expect(parseDeferredPayload(encoded)).toMatchObject({ acquisitionInvite: 'alice', trackedLink: 'alice' })
            localStorage.clear()
            applyDeferredPayload(parseDeferredPayload(encoded)!)
            expect(readInviteCode()).toBe('alice')
            expect(readInviteIntent()).toBe('acquisition')
        }
    )

    it('lets a payload invite win over a passive one on restore', () => {
        stashAcquisitionInvite('creator')
        applyDeferredPayload(parseDeferredPayload('pnutdl=1&tl=creator&invite=friend&acq_invite=creator')!)
        expect(readInviteCode()).toBe('friend')
        expect(readInviteIntent()).toBe('explicit')
    })

    it.each(['explicit', 'explicit-owned', 'passive-owned'] as const)(
        'never lets a passive payload replace a %s stash',
        (state) => {
            if (state === 'passive-owned') stashAcquisitionInvite('dave')
            else stashInvite('dave', EInviteType.DIRECT)
            if (state !== 'explicit') bindInviteToUser('account-a')
            applyDeferredPayload(parseDeferredPayload('pnutdl=1&tl=alice&acq_invite=alice')!)
            expect(readInviteCode()).toBe('dave')
            expect(readInviteUserId()).toBe(state === 'explicit' ? '' : 'account-a')
        }
    )

    it('drops a passive inviter that is not a username', () => {
        applyDeferredPayload(parseDeferredPayload('pnutdl=1&tl=alice&acq_invite=al%2Fice')!)
        expect(readInviteCode()).toBe('')
    })

    it.each(['dnt', 'gpc', 'declined'] as const)(
        'keeps the passive inviter but leaves the journey and web id behind under %s',
        (condition) => {
            saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, journey)
            stashAcquisitionInvite('alice')
            deny(condition)
            const parsed = parseDeferredPayload(
                buildDeferredPayload('/home', undefined, 'ios', { trackedLink: 'alice' })
            )!
            expect(parsed.acquisitionInvite).toBe('alice')
            expect(parsed.attribution).toBeUndefined()
            expect(parsed.webDistinctId).toBeUndefined()
        }
    )

    it.each([true, false])(
        'restores the journey and web id only under tracked consent (allowed: %s)',
        async (allowed) => {
            saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, journey)
            stashAcquisitionInvite('alice')
            const referrer = buildDeferredPayload('/home', undefined, 'android', { trackedLink: 'alice' })
            expect(parseDeferredPayload(referrer)).toMatchObject({ webDistinctId: WEB_ID, trackedLink: 'alice' })
            localStorage.clear()
            clearCookies()
            if (!allowed) deny('dnt')
            mockIsAndroidNative.mockReturnValue(true)
            getReferrer.mockResolvedValue({ referrer })
            await restoreDeferredContext()
            expect(readInviteCode()).toBe('alice')
            expect(readSignupAttribution()?.journeyId).toBe(allowed ? journey.journeyId : undefined)
            if (allowed) expect(posthogRegisterOnce).toHaveBeenCalledWith({ web_distinct_id: WEB_ID })
            else expect(posthogRegisterOnce).not.toHaveBeenCalled()
        }
    )

    describe('Play referrer budget for a tagged /go journey', () => {
        const goJourney = () => ({
            ...journey,
            firstTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: 'google',
                utmMedium: 'cpc',
                utmCampaign: 'ar-search-brand-2026',
                referrerHost: 'www.google.com',
            },
            lastTouch: {
                occurredAt: new Date().toISOString(),
                utmSource: 'instagram',
                utmMedium: 'ambassador',
                utmCampaign: 'go',
                utmContent: 'c9999',
                referrerHost: 'l.instagram.com',
            },
        })

        // A badge creator's longer name can push `at` out; the only mapped creator today is 11 characters.
        it.each([
            ['a'.repeat(20), []],
            ['juanacervio', ['nita']],
        ])('keeps the journey for an earlier ad touch and creator %s', (username, badges) => {
            saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, goJourney())
            if (badges.length) saveToCookie('campaignTagsV2', badges)
            stashAcquisitionInvite(username)
            const encoded = buildDeferredPayload('/home', undefined, 'android', { trackedLink: username })
            expect(encodeURIComponent(encoded).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
            const parsed = parseDeferredPayload(encoded)!
            expect(parsed.attribution?.lastTouch).toMatchObject({ utmSource: 'instagram', utmContent: 'c9999' })
            expect(parsed.acquisitionInvite).toBe(username)
            expect(new URLSearchParams(encoded).getAll('badge_campaign')).toEqual(badges)
        })

        it('keeps the inviter for a 64-character creator', () => {
            const username = 'a'.repeat(64)
            saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, goJourney())
            saveToCookie('campaignTagsV2', ['nita'])
            stashAcquisitionInvite(username)
            const encoded = buildDeferredPayload('/home', undefined, 'android', { trackedLink: username })
            expect(encodeURIComponent(encoded).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
            const parsed = parseDeferredPayload(encoded)!
            expect(parsed).toMatchObject({ acquisitionInvite: username, trackedLink: username })
            expect(parsed.attribution?.journeyId).toBe(journey.journeyId)
            expect(parsed.attribution?.lastTouch).toBeUndefined()
            expect(Object.keys(parsed.attribution!.firstTouch)).toEqual(['occurredAt'])
        })

        const playPayload = (touches: { firstTouch: object; lastTouch?: object }, username = 'juanacervio') => {
            saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, { ...journey, ...touches })
            saveToCookie('campaignTagsV2', ['nita'])
            stashAcquisitionInvite(username)
            const encoded = buildDeferredPayload('/home', undefined, 'android', { trackedLink: username })
            expect(encodeURIComponent(encoded).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
            const parsed = parseDeferredPayload(encoded)!
            expect(parsed).toMatchObject({ acquisitionInvite: username, badgeCampaigns: ['nita'] })
            expect(parsed.attribution?.journeyId).toBe(journey.journeyId)
            return parsed.attribution!
        }
        const adTouch = {
            occurredAt: new Date().toISOString(),
            utmSource: 'google',
            utmMedium: 'cpc',
            utmCampaign: 'ar-search-brand-2026',
            referrerHost: 'www.google.com',
        }

        it('keeps the tags of a tagged boost after an earlier ad touch', () => {
            const attribution = playPayload({
                firstTouch: adTouch,
                lastTouch: {
                    occurredAt: new Date().toISOString(),
                    utmSource: 'instagram',
                    utmMedium: 'cpc',
                    utmCampaign: 'nita-boost-2026-11-ar',
                    utmContent: 'reel-a-es',
                    referrerHost: 'l.instagram.com',
                },
            })
            expect(attribution.firstTouch).toMatchObject({ utmSource: 'google', utmCampaign: 'ar-search-brand-2026' })
            expect(attribution.lastTouch).toMatchObject({
                utmSource: 'instagram',
                utmMedium: 'cpc',
                utmCampaign: 'nita-boost-2026-11-ar',
            })
        })

        it('keeps the campaign of a single touch with a 64-character campaign', () => {
            const attribution = playPayload({
                firstTouch: {
                    occurredAt: new Date().toISOString(),
                    utmSource: 'instagram',
                    utmMedium: 'cpc',
                    utmCampaign: 'c'.repeat(64),
                    utmContent: 'n'.repeat(30),
                    referrerHost: 'l.instagram.com',
                },
            })
            expect(attribution.firstTouch).toMatchObject({ utmSource: 'instagram', utmCampaign: 'c'.repeat(64) })
        })

        // The visit event holds every tag under the journey ID, so the bare journey still joins them.
        it('keeps the journey for an earlier ad touch and four 64-character go tags', () => {
            playPayload(
                {
                    firstTouch: adTouch,
                    lastTouch: {
                        occurredAt: new Date().toISOString(),
                        utmSource: 's'.repeat(64),
                        utmMedium: 'cpc',
                        utmCampaign: 'c'.repeat(64),
                        utmContent: 'n'.repeat(64),
                        referrerHost: `${'r'.repeat(60)}.com`,
                    },
                },
                'a'.repeat(20)
            )
        })

        it('keeps the /go code and referrer host when the journey is reduced', () => {
            const attribution = playPayload({
                firstTouch: { ...adTouch, utmContent: 'brand-exact-es-ar-v2' },
                lastTouch: {
                    occurredAt: new Date().toISOString(),
                    utmMedium: 'ambassador',
                    utmCampaign: 'boost-nita-2026a',
                    utmContent: 'c9999',
                    referrerHost: 'l.instagram.com',
                },
            })
            // The dropped ad content shows the reduced journey was the one sent.
            expect(attribution.firstTouch.utmContent).toBeUndefined()
            expect(attribution.lastTouch).toMatchObject({
                utmMedium: 'ambassador',
                utmCampaign: 'boost-nita-2026a',
                utmContent: 'c9999',
                referrerHost: 'l.instagram.com',
            })
        })
    })

    describe('Play referrer budget without a tracked link', () => {
        const plainPayload = (context: object, badges: string[] = []) => {
            saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, { ...journey, ...context })
            if (badges.length) saveToCookie('campaignTagsV2', badges)
            const encoded = buildDeferredPayload('/home', undefined, 'android')
            expect(encodeURIComponent(encoded).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
            expect(new URLSearchParams(encoded).getAll('badge_campaign')).toEqual(badges)
            return parseDeferredPayload(encoded)!.attribution
        }
        const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()

        // A reduced last touch with no campaign would report blank last-touch fields instead of the first touch.
        it('drops a referrer-only last touch from a reduced journey', () => {
            const attribution = plainPayload({
                firstTouch: {
                    occurredAt: at(30),
                    utmSource: 'google',
                    utmMedium: 'cpc',
                    utmCampaign: 'c'.repeat(64),
                    utmContent: 'n'.repeat(64),
                    referrerHost: 'www.google.com',
                },
                lastTouch: { occurredAt: at(1), referrerHost: 'www.reddit.com' },
            })!
            expect(attribution.firstTouch).toMatchObject({ utmSource: 'google', utmCampaign: 'c'.repeat(64) })
            expect(attribution.firstTouch.utmContent).toBeUndefined()
            expect(attribution.lastTouch).toBeUndefined()
        })

        it('keeps the content landing when it is the only touch with a campaign', () => {
            const attribution = plainPayload(
                {
                    firstTouch: { occurredAt: at(30) },
                    firstContentTouch: {
                        occurredAt: at(20),
                        utmSource: 'google',
                        utmMedium: 'organic',
                        utmCampaign: 'seo-camp',
                        utmContent: 'n'.repeat(64),
                    },
                    lastTouch: { occurredAt: at(1), referrerHost: 'www.reddit.com' },
                },
                ['b'.repeat(40), 'd'.repeat(40), 'e'.repeat(40)]
            )!
            expect(attribution.firstContentTouch).toMatchObject({ utmCampaign: 'seo-camp' })
            expect(attribution.firstContentTouch?.utmContent).toBeUndefined()
        })

        // Only a tracked link's visit event can join a bare journey; elsewhere it carries nothing.
        it('never sends the bare journey', () => {
            const long = { utmSource: 's'.repeat(64), utmMedium: 'cpc', utmCampaign: 'c'.repeat(64) }
            const attribution = plainPayload({
                firstTouch: { occurredAt: at(30), ...long },
                lastTouch: { occurredAt: at(1), ...long, utmCampaign: 'd'.repeat(64) },
            })
            expect(attribution).toBeUndefined()
        })
    })

    it('trims Android payload bytes without downgrading the passive inviter', () => {
        saveToCookie(SIGNUP_ATTRIBUTION_COOKIE, {
            ...journey,
            firstTouch: { ...journey.firstTouch, utmCampaign: 'x'.repeat(64), utmContent: 'y'.repeat(64) },
        })
        stashAcquisitionInvite('a'.repeat(64))
        const encoded = buildDeferredPayload('/home?' + 'x'.repeat(600), undefined, 'android', {
            trackedLink: 'a'.repeat(64),
        })
        expect(encodeURIComponent(encoded).length).toBeLessThanOrEqual(MAX_PLAY_REFERRER_LENGTH)
        expect(parseDeferredPayload(encoded)?.acquisitionInvite).toBe('a'.repeat(64))
        expect(parseLegacyDeferredPayload(encoded)?.invite).toBeUndefined()
    })
})
