import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { trackGateBlocked } from '../analytics'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const capture = posthog.capture as jest.Mock

describe('trackGateBlocked (TASK-25448)', () => {
    beforeEach(() => capture.mockClear())

    it('sends the reason code and the whole hours waited on a provider', () => {
        const now = Date.parse('2026-12-01T12:00:00Z')
        trackGateBlocked('FASTER_PAYMENTS_GB', 'waiting-on-provider', 'bridge_processing', '2026-11-28T11:40:00Z', now)
        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_GATE_BLOCKED, {
            corridor: 'FASTER_PAYMENTS_GB',
            gate_kind: 'waiting-on-provider',
            reason_code: 'bridge_processing',
            pending_hours: 72,
        })
    })

    it('sends only the corridor and kind when the gate has no reason or start time', () => {
        trackGateBlocked('SEPA_EU', 'needs-identity')
        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_GATE_BLOCKED, {
            corridor: 'SEPA_EU',
            gate_kind: 'needs-identity',
        })
    })

    it('drops an unreadable start time instead of sending NaN', () => {
        trackGateBlocked('ACH_US', 'restart-identity', 'document_country_unsupported', 'not-a-date')
        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_GATE_BLOCKED, {
            corridor: 'ACH_US',
            gate_kind: 'restart-identity',
            reason_code: 'document_country_unsupported',
        })
    })
})
