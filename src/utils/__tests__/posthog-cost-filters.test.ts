import posthog, { type CaptureResult } from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import {
    capSessionEvent,
    EVENT_SESSION_CAPS_FLAG,
    eventSessionCapsFrom,
    isDroppedUiMicroEvent,
    normalizePageviewPathname,
    PAGEVIEW_BURST_WINDOW_MS,
    resetPageviewBurstStateForTests,
    suppressBurstPageview,
    suppressRepeatedView,
    trackEventSessionCaps,
} from '../posthog-cost-filters'

function makeEvent(event: string, properties: Record<string, unknown> = {}): CaptureResult {
    return { event, properties } as unknown as CaptureResult
}

describe('isDroppedUiMicroEvent (TASK-26079)', () => {
    it.each([
        ANALYTICS_EVENTS.CONTROL_USED,
        ANALYTICS_EVENTS.ADD_MONEY_VIEWED,
        ANALYTICS_EVENTS.ATTENTION_SHOWN,
        ANALYTICS_EVENTS.KYC_SDK_STEP,
        ANALYTICS_EVENTS.KYC_SDK_STATUS_CHANGED,
        ANALYTICS_EVENTS.HOME_SUBMENU_TAPPED,
        ANALYTICS_EVENTS.VERIFIED_PAGE_METHOD_TAPPED,
        ANALYTICS_EVENTS.VERIFIED_PAGE_SHOWN,
        ANALYTICS_EVENTS.VERIFIED_PAGE_ROWS_RESOLVED,
        ANALYTICS_EVENTS.KYC_PV_VERIFIED_VIEWED,
        ANALYTICS_EVENTS.KYC_PV_STEP_VIEWED,
        ANALYTICS_EVENTS.KYC_PV_PICKER_OPENED,
        ANALYTICS_EVENTS.KYC_PV_PICKER_CLOSED,
        ANALYTICS_EVENTS.ADD_MONEY_BACK_TAPPED,
        ANALYTICS_EVENTS.KYC_SDK_CLOSED,
    ])('drops verified 0-reader micro-event %s', (eventName) => {
        expect(isDroppedUiMicroEvent(eventName)).toBe(true)
    })

    it.each([
        ANALYTICS_EVENTS.KYC_PV_VIEWED,
        ANALYTICS_EVENTS.KYC_SDK_LAUNCHED,
        ANALYTICS_EVENTS.KYC_PV_STEP_SAVED,
        ANALYTICS_EVENTS.CARD_STATE_VIEWED,
        ANALYTICS_EVENTS.HOME_CHECKLIST_ITEM_CLICKED,
        ANALYTICS_EVENTS.SUPPORT_CHAT_OPENED,
        ANALYTICS_EVENTS.WEBAUTHN_CEREMONY,
        ANALYTICS_EVENTS.QR_PAYMENT_STAGE,
        ANALYTICS_EVENTS.LOGIN,
        ANALYTICS_EVENTS.SIGNUP_STEP_VIEWED,
        ANALYTICS_EVENTS.SIGNUP_COMPLETED,
        ANALYTICS_EVENTS.DEFERRED_LINK_RESTORED,
        '$pageview',
    ])('preserves active reporting event %s', (eventName) => {
        expect(isDroppedUiMicroEvent(eventName)).toBe(false)
    })
})

const DAY_1 = Date.UTC(2026, 11, 23, 12)
const DAY_2 = DAY_1 + 24 * 60 * 60 * 1000
const APP = { $session_id: 's1', distinct_id: 'person-1' }

describe('suppressRepeatedView', () => {
    beforeEach(() => {
        window.localStorage.clear()
    })

    /** Whether a fresh event with these properties goes out. */
    const sent = (
        event: string,
        properties: Record<string, unknown> = {},
        { isNativeBuild = true, now = DAY_1 } = {}
    ) => suppressRepeatedView(makeEvent(event, { ...APP, ...properties }), { isNativeBuild, now: () => now }) !== null

    it.each([
        [ANALYTICS_EVENTS.HOME_VIEWED, {}],
        [ANALYTICS_EVENTS.ACTIVATION_STEP_VIEWED, { step: 'verify' }],
    ])('sends %s once per person and UTC day, also in a new session', (event, properties) => {
        expect(sent(event, properties)).toBe(true)
        expect(sent(event, properties)).toBe(false)
        expect(sent(event, { ...properties, $session_id: 's2' })).toBe(false)
        expect(sent(event, properties, { now: DAY_2 })).toBe(true)
    })

    it('sends a daily view again for another person on the same device', () => {
        expect(sent(ANALYTICS_EVENTS.HOME_VIEWED)).toBe(true)
        expect(sent(ANALYTICS_EVENTS.HOME_VIEWED, { distinct_id: 'person-2' })).toBe(true)
    })

    it('sends Home again after signup_completed, which the signup funnel needs', () => {
        expect(sent(ANALYTICS_EVENTS.HOME_VIEWED)).toBe(true)
        expect(sent(ANALYTICS_EVENTS.SIGNUP_COMPLETED)).toBe(true)
        expect(sent(ANALYTICS_EVENTS.HOME_VIEWED)).toBe(true)
        expect(sent(ANALYTICS_EVENTS.HOME_VIEWED)).toBe(false)
    })

    it.each([
        [ANALYTICS_EVENTS.KYC_PV_VIEWED, { entry: 'home', status: null }, { entry: 'home', status: 'rejected' }],
        [ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, { source: 'profile_header' }, { source: 'invite_modal' }],
        [
            ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN,
            { source: 'badge_detail', badge_code: 'FIRST_SPEND' },
            { source: 'badge_detail', badge_code: 'EARLY_BIRD' },
        ],
    ])('sends %s once per session and state: %j, then %j', (event, first, other) => {
        expect(sent(event, first)).toBe(true)
        expect(sent(event, first)).toBe(false)
        expect(sent(event, other)).toBe(true)
        expect(sent(event, first, { now: DAY_2 })).toBe(true)
        expect(sent(event, { ...first, $session_id: 's2' })).toBe(true)
    })

    it('sends the checklist again in a new session, which the milestone queries need', () => {
        expect(sent(ANALYTICS_EVENTS.HOME_CHECKLIST_VIEWED)).toBe(true)
        expect(sent(ANALYTICS_EVENTS.HOME_CHECKLIST_VIEWED)).toBe(false)
        expect(sent(ANALYTICS_EVENTS.HOME_CHECKLIST_VIEWED, { $session_id: 's2' })).toBe(true)
    })

    it('sends a native page view once per path, session and day', () => {
        expect(sent('$pageview', { $pathname: '/home/' })).toBe(true)
        expect(sent('$pageview', { $pathname: '/card' })).toBe(true)
        expect(sent('$pageview', { $pathname: '/home' })).toBe(false)
        expect(sent('$pageview', { $pathname: '/home', $session_id: 's2' })).toBe(true)
        expect(sent('$pageview', { $pathname: '/home', $session_id: 's2' }, { now: DAY_2 })).toBe(true)
    })

    it.each(['/add-money', '/add-money/crypto/'])(
        'keeps every native page view of %s for the Activation board',
        (path) => {
            expect(sent('$pageview', { $pathname: path })).toBe(true)
            expect(sent('$pageview', { $pathname: path })).toBe(true)
        }
    )

    it('keeps every web page view', () => {
        expect(sent('$pageview', { $pathname: '/' }, { isNativeBuild: false })).toBe(true)
        expect(sent('$pageview', { $pathname: '/' }, { isNativeBuild: false })).toBe(true)
    })

    it.each([
        ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_DETAILS_VIEWED,
        ANALYTICS_EVENTS.CARD_STATE_VIEWED,
        ANALYTICS_EVENTS.CARD_GATE_STEP_VIEWED,
        ANALYTICS_EVENTS.SUPPORT_CHAT_OPENED,
        ANALYTICS_EVENTS.QR_PAYMENT_STAGE,
        ANALYTICS_EVENTS.SIGNUP_STEP_VIEWED,
        '$exception',
        '$set',
    ])('never drops a repeated %s', (event) => {
        expect(sent(event)).toBe(true)
        expect(sent(event)).toBe(true)
    })

    it('stores no path and no person id', () => {
        sent('$pageview', { $pathname: '/send/someone', distinct_id: 'person-secret' })
        const stored = window.localStorage.getItem('ph_session_dedup_v1') ?? ''
        expect(stored).not.toBe('')
        expect(stored).not.toContain('someone')
        expect(stored).not.toContain('person-secret')
    })

    it.each([{ $session_id: undefined }, { distinct_id: undefined }])(
        'sends every view when an id is missing: %j',
        (ids) => {
            expect(sent(ANALYTICS_EVENTS.HOME_VIEWED, ids)).toBe(true)
            expect(sent(ANALYTICS_EVENTS.HOME_VIEWED, ids)).toBe(true)
        }
    )

    it('starts over from the format that older app versions stored', () => {
        window.localStorage.setItem('ph_session_dedup_v1', JSON.stringify({ sid: 's1', seen: ['home_viewed'] }))
        expect(sent(ANALYTICS_EVENTS.HOME_VIEWED)).toBe(true)
        expect(sent(ANALYTICS_EVENTS.HOME_VIEWED)).toBe(false)
    })

    it('sends every view when localStorage throws', () => {
        const spy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('private mode')
        })
        try {
            expect(sent(ANALYTICS_EVENTS.HOME_VIEWED)).toBe(true)
            expect(sent(ANALYTICS_EVENTS.HOME_VIEWED)).toBe(true)
        } finally {
            spy.mockRestore()
        }
    })
})

/*
 * The repeat filter sends everything when an id is missing, so an SDK upgrade
 * that stops setting them would switch it off without a failure anywhere else.
 */
it('gets the person and session ids from the installed posthog-js', () => {
    const captured: CaptureResult[] = []
    const client = posthog.init(
        'phc_test',
        {
            api_host: 'https://eu.i.posthog.com',
            persistence: 'memory',
            autocapture: false,
            capture_pageview: false,
            capture_pageleave: false,
            disable_session_recording: true,
            advanced_disable_flags: true,
            before_send: (event) => {
                if (event) captured.push(event)
                return null // nothing leaves the test
            },
        },
        'cost-filters'
    )
    client.capture(ANALYTICS_EVENTS.HOME_VIEWED)
    expect(captured).toHaveLength(1)
    expect(captured[0].properties.distinct_id).toEqual(expect.stringMatching(/./))
    expect(captured[0].properties.$session_id).toEqual(expect.stringMatching(/./))
})

describe('the per-session event cap', () => {
    beforeEach(() => {
        window.localStorage.clear()
    })

    const countSent = (event: string, times: number, caps = eventSessionCapsFrom(undefined), properties = {}) =>
        Array.from({ length: times }).filter(
            () => capSessionEvent(makeEvent(event, { ...APP, ...properties }), { caps, now: () => DAY_1 }) !== null
        ).length

    it('caps page views at 10 per path and session', () => {
        expect(countSent('$pageview', 12, undefined, { $pathname: '/' })).toBe(10)
        expect(countSent('$pageview', 12, undefined, { $pathname: '/pricing' })).toBe(10)
        expect(countSent('$pageview', 1, undefined, { $pathname: '/', $session_id: 's2' })).toBe(1)
    })

    it('never caps the add-money pages, unless the flag stops page views', () => {
        expect(countSent('$pageview', 30, undefined, { $pathname: '/add-money/crypto/' })).toBe(30)
        expect(countSent('$pageview', 30, eventSessionCapsFrom({ $pageview: 0 }), { $pathname: '/add-money' })).toBe(0)
    })

    it('caps sampled performance events only when the flag asks for it', () => {
        expect(countSent('$web_vitals', 30)).toBe(30)
        expect(countSent('$web_vitals', 30, eventSessionCapsFrom({ $web_vitals: 3 }))).toBe(3)
        expect(countSent('$web_vitals', 30, eventSessionCapsFrom({ $web_vitals: 0 }))).toBe(0)
    })

    it.each([
        ANALYTICS_EVENTS.SIGNUP_COMPLETED,
        ANALYTICS_EVENTS.QR_PAYMENT_STAGE,
        ANALYTICS_EVENTS.KYC_SUBMITTED,
        '$exception',
        '$identify',
    ])('cannot cap %s, whatever the payload says', (event) => {
        expect(countSent(event, 30, eventSessionCapsFrom({ [event]: 0 }))).toBe(30)
    })

    it.each([
        undefined,
        null,
        'text',
        3,
        [],
        { $pageview: -1 },
        { $pageview: '0' },
        { $pageview: 1.5 },
        { $pageview: null },
    ])('keeps the default caps for an unreadable payload: %j', (payload) => {
        expect(eventSessionCapsFrom(payload)).toEqual(eventSessionCapsFrom(undefined))
    })

    it('reads the caps from the flag, without a $feature_flag_called event, and goes back when it is off', () => {
        let onFlags: () => void = () => {}
        const getFeatureFlagResult = jest.fn((): unknown => ({ payload: { $pageview: 0 } }))
        trackEventSessionCaps({
            onFeatureFlags: (callback: () => void) => {
                onFlags = callback
                return () => {}
            },
            getFeatureFlagResult,
        } as never)
        const pageview = () => capSessionEvent(makeEvent('$pageview', { ...APP, $pathname: '/' }))

        expect(pageview()).not.toBeNull()
        onFlags()
        expect(getFeatureFlagResult).toHaveBeenCalledWith(EVENT_SESSION_CAPS_FLAG, { send_event: false })
        expect(pageview()).toBeNull()
        getFeatureFlagResult.mockReturnValue(undefined)
        onFlags()
        expect(pageview()).not.toBeNull()
    })
})

describe('suppressBurstPageview (TASK-26079)', () => {
    beforeEach(() => {
        window.sessionStorage.clear()
        resetPageviewBurstStateForTests()
    })

    it('normalizes trailing slashes while preserving root /', () => {
        expect(normalizePageviewPathname('/')).toBe('/')
        expect(normalizePageviewPathname('///')).toBe('/')
        expect(normalizePageviewPathname('/home/')).toBe('/home')
        expect(normalizePageviewPathname('/home')).toBe('/home')
    })

    it('drops native root / redirect shell pageviews while preserving web / landing pageviews', () => {
        const nativeRoot = makeEvent('$pageview', {
            $session_id: 's1',
            $pathname: '/',
            $current_url: 'capacitor://localhost/',
        })
        expect(suppressBurstPageview(nativeRoot, { isNativeBuild: true, now: () => 1_000 })).toBeNull()

        const webRoot = makeEvent('$pageview', {
            $session_id: 's1',
            $pathname: '/',
            $current_url: 'https://peanut.me/?utm_source=x',
        })
        expect(suppressBurstPageview(webRoot, { isNativeBuild: false, now: () => 1_000 })).toBe(webRoot)
    })

    it('collapses same-path bursts (including trailing-slash variants) within 2s while keeping real navigations', () => {
        let now = 10_000
        const clock = () => now

        const home1 = makeEvent('$pageview', { $session_id: 's1', $pathname: '/home/' })
        expect(suppressBurstPageview(home1, { isNativeBuild: true, now: clock })).toBe(home1)

        // Same path 150ms later (without trailing slash) -> dropped
        now += 150
        expect(
            suppressBurstPageview(makeEvent('$pageview', { $session_id: 's1', $pathname: '/home' }), {
                isNativeBuild: true,
                now: clock,
            })
        ).toBeNull()

        // Real navigation to /card -> kept
        now += 200
        const card = makeEvent('$pageview', { $session_id: 's1', $pathname: '/card/' })
        expect(suppressBurstPageview(card, { isNativeBuild: true, now: clock })).toBe(card)

        // Returning to /home immediately -> kept (different from last kept path /card)
        now += 200
        const homeBack = makeEvent('$pageview', { $session_id: 's1', $pathname: '/home/' })
        expect(suppressBurstPageview(homeBack, { isNativeBuild: true, now: clock })).toBe(homeBack)

        // Same path again after the burst window expires -> kept
        now += PAGEVIEW_BURST_WINDOW_MS
        const homeLater = makeEvent('$pageview', { $session_id: 's1', $pathname: '/home/' })
        expect(suppressBurstPageview(homeLater, { isNativeBuild: true, now: clock })).toBe(homeLater)
    })

    it('deduplicates across a sub-2s reload via sessionStorage without storing raw paths', () => {
        const first = makeEvent('$pageview', {
            $session_id: 's1',
            $current_url: 'https://localhost/home/?secret=should-not-store',
        })
        expect(suppressBurstPageview(first, { isNativeBuild: true, now: () => 5_000 })).toBe(first)

        const rawStored = window.sessionStorage.getItem('ph_last_pageview_v1') ?? ''
        expect(rawStored).not.toContain('/home')
        expect(rawStored).not.toContain('should-not-store')

        // Simulate a reload clearing module memory while sessionStorage survives
        jest.isolateModules(() => {
            const fresh = require('../posthog-cost-filters') as typeof import('../posthog-cost-filters')
            expect(
                fresh.suppressBurstPageview(
                    makeEvent('$pageview', { $session_id: 's1', $current_url: 'https://localhost/home/' }),
                    { isNativeBuild: true, now: () => 5_500 }
                )
            ).toBeNull()
        })
    })
})
