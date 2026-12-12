import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { openRequestHref } from '../openRequest'
import { verificationHref } from '../verificationRoutes'

const e = (state: FeatureReportEntry['state'], more: Partial<FeatureReportEntry> = {}): FeatureReportEntry => ({
    state,
    ...more,
})
const STEP = e('action_required', { action: 'sumsub:card' })
const report = (over: Partial<FeatureReport> = {}): FeatureReport => ({
    qr: e('on'),
    bank: { ...e('on'), accounts: { USD: e('on'), EUR: e('on') } },
    local: { ...e('on'), accounts: {} },
    card: e('on'),
    ...over,
})

describe('openRequestHref: where a KYC email or push for a request leads', () => {
    it('opens the drawer of the first account that needs a step', () => {
        const withStep = report({ bank: { ...e('on'), accounts: { USD: e('on'), EUR: STEP } } })
        expect(openRequestHref(withStep)).toBe(verificationHref('account', 'EUR'))
    })

    // Neon review of Release 171: the card drawer had no step, so the link ended on "Got it"
    it("opens the card screen, which holds the card's step, as Home's card task does", () => {
        expect(openRequestHref(report({ card: STEP }))).toBe('/card')
    })

    it('opens the information request directly when bank is active (state === on) with an open request', () => {
        const activeWithRequest = report({
            bank: {
                ...e('on'),
                accounts: { USD: e('on'), EUR: e('on') },
                informationRequest: {
                    id: 'creq_active_1',
                    provider: 'bridge',
                    state: 'open',
                    deadline: '2027-01-04T00:00:00.000Z',
                    onExpiry: 'pause_account',
                    itemCount: 1,
                },
            },
        })
        expect(openRequestHref(activeWithRequest)).toBe('/settings/verification/request?request=creq_active_1')
    })

    it('goes Home when nothing asks for a step', () => {
        expect(openRequestHref(report())).toBe('/home')
        expect(openRequestHref(undefined)).toBe('/home')
    })
})
