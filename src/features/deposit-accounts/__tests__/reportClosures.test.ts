import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { closeRefusedCorridors } from '../reportClosures'
import { emptyCorridorRecord } from '../rails'
import type { UnavailableCorridor } from '../types'

const e = (state: FeatureReportEntry['state']): FeatureReportEntry => ({ state })
const report: FeatureReport = {
    qr: e('on'),
    bank: { ...e('on'), accounts: { USD: e('on'), EUR: e('on'), GBP: e('refused'), MXN: e('on') } },
    local: { ...e('on'), accounts: {} },
    card: e('on'),
}
const withheld = (cause: UnavailableCorridor['cause']): UnavailableCorridor => ({
    railId: 'bridge.faster_payments_gb',
    method: 'FASTER_PAYMENTS_GB',
    country: 'GB',
    currency: 'GBP',
    reason: 'not-offered',
    cause,
})

describe('closeRefusedCorridors', () => {
    it('reads a refusal in the report as the residence closing the corridor', () => {
        const { unavailable } = closeRefusedCorridors(report, [], {
            accounts: emptyCorridorRecord(),
            claimable: emptyCorridorRecord(),
            unavailable: { ...emptyCorridorRecord(), FASTER_PAYMENTS_GB: withheld('not-open') },
        })
        expect(unavailable.FASTER_PAYMENTS_GB?.cause).toBe('residence-restricted')
    })

    // a paused rail is no residence rule: its holders keep the paused drawer
    it('keeps a paused corridor paused', () => {
        const { unavailable } = closeRefusedCorridors(report, [], {
            accounts: emptyCorridorRecord(),
            claimable: emptyCorridorRecord(),
            unavailable: { ...emptyCorridorRecord(), FASTER_PAYMENTS_GB: withheld('paused') },
        })
        expect(unavailable.FASTER_PAYMENTS_GB?.cause).toBe('paused')
    })
})
