import type { CaptureResult } from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import {
    isDroppedUiMicroEvent,
    normalizePageviewPathname,
    PAGEVIEW_BURST_WINDOW_MS,
    resetPageviewBurstStateForTests,
    suppressBurstPageview,
    suppressDuplicateSessionViewEvent,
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

describe('suppressDuplicateSessionViewEvent (TASK-26079)', () => {
    beforeEach(() => {
        window.localStorage.clear()
    })

    it('deduplicates home_viewed and home_checklist_viewed once per session and re-emits on session rotation', () => {
        const home1 = makeEvent(ANALYTICS_EVENTS.HOME_VIEWED, { $session_id: 's1', screen_id: 'home' })
        expect(suppressDuplicateSessionViewEvent(home1)).toBe(home1)
        expect(
            suppressDuplicateSessionViewEvent(makeEvent(ANALYTICS_EVENTS.HOME_VIEWED, { $session_id: 's1' }))
        ).toBeNull()

        const checklist1 = makeEvent(ANALYTICS_EVENTS.HOME_CHECKLIST_VIEWED, { $session_id: 's1' })
        expect(suppressDuplicateSessionViewEvent(checklist1)).toBe(checklist1)
        expect(
            suppressDuplicateSessionViewEvent(makeEvent(ANALYTICS_EVENTS.HOME_CHECKLIST_VIEWED, { $session_id: 's1' }))
        ).toBeNull()

        // New session resets the seen set
        const home2 = makeEvent(ANALYTICS_EVENTS.HOME_VIEWED, { $session_id: 's2' })
        expect(suppressDuplicateSessionViewEvent(home2)).toBe(home2)
    })

    it('deduplicates activation_step_viewed per (session, step) so distinct steps still record once', () => {
        const verify1 = makeEvent(ANALYTICS_EVENTS.ACTIVATION_STEP_VIEWED, { $session_id: 's1', step: 'verify' })
        const addMoney1 = makeEvent(ANALYTICS_EVENTS.ACTIVATION_STEP_VIEWED, { $session_id: 's1', step: 'add_money' })
        expect(suppressDuplicateSessionViewEvent(verify1)).toBe(verify1)
        expect(
            suppressDuplicateSessionViewEvent(
                makeEvent(ANALYTICS_EVENTS.ACTIVATION_STEP_VIEWED, { $session_id: 's1', step: 'verify' })
            )
        ).toBeNull()
        expect(suppressDuplicateSessionViewEvent(addMoney1)).toBe(addMoney1)
        expect(
            suppressDuplicateSessionViewEvent(
                makeEvent(ANALYTICS_EVENTS.ACTIVATION_STEP_VIEWED, { $session_id: 's1', step: 'add_money' })
            )
        ).toBeNull()
    })

    it('deduplicates referral_cta_shown per (session, source, channel, badge_code)', () => {
        const profilePill = makeEvent(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
            $session_id: 's1',
            source: 'profile_header',
        })
        const inviteModal = makeEvent(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
            $session_id: 's1',
            source: 'invite_modal',
            channel: 'qr_shown',
        })
        const badgeA = makeEvent(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
            $session_id: 's1',
            source: 'badge_detail',
            badge_code: 'FIRST_SPEND',
        })
        const badgeB = makeEvent(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
            $session_id: 's1',
            source: 'badge_detail',
            badge_code: 'EARLY_BIRD',
        })
        expect(suppressDuplicateSessionViewEvent(profilePill)).toBe(profilePill)
        expect(
            suppressDuplicateSessionViewEvent(
                makeEvent(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, { $session_id: 's1', source: 'profile_header' })
            )
        ).toBeNull()
        expect(suppressDuplicateSessionViewEvent(inviteModal)).toBe(inviteModal)
        expect(
            suppressDuplicateSessionViewEvent(
                makeEvent(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
                    $session_id: 's1',
                    source: 'invite_modal',
                    channel: 'qr_shown',
                })
            )
        ).toBeNull()
        expect(suppressDuplicateSessionViewEvent(badgeA)).toBe(badgeA)
        expect(suppressDuplicateSessionViewEvent(badgeB)).toBe(badgeB)
        expect(
            suppressDuplicateSessionViewEvent(
                makeEvent(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
                    $session_id: 's1',
                    source: 'badge_detail',
                    badge_code: 'FIRST_SPEND',
                })
            )
        ).toBeNull()
    })

    it('passes non-target events and events without $session_id through untouched', () => {
        const other = makeEvent('card_state_viewed', { $session_id: 's1' })
        expect(suppressDuplicateSessionViewEvent(other)).toBe(other)

        const noSession = makeEvent(ANALYTICS_EVENTS.HOME_VIEWED, {})
        expect(suppressDuplicateSessionViewEvent(noSession)).toBe(noSession)
        expect(suppressDuplicateSessionViewEvent(makeEvent(ANALYTICS_EVENTS.HOME_VIEWED, {}))).not.toBeNull()
    })

    it('fails open when localStorage throws', () => {
        const spy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('private mode')
        })
        try {
            const ev = makeEvent(ANALYTICS_EVENTS.HOME_VIEWED, { $session_id: 's1' })
            expect(suppressDuplicateSessionViewEvent(ev)).toBe(ev)
        } finally {
            spy.mockRestore()
        }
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
