import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { isProviderVerified } from '../providerVerified'

const e = (state: FeatureReportEntry['state']): FeatureReportEntry => ({ state })

function report(over: { usd?: string; ars?: string; card?: string; qr?: string; bank?: string } = {}): FeatureReport {
    return {
        qr: e((over.qr ?? 'ready') as FeatureReportEntry['state']),
        bank: {
            ...e((over.bank ?? 'ready') as FeatureReportEntry['state']),
            accounts: { USD: e((over.usd ?? 'ready') as FeatureReportEntry['state']), EUR: e('ready') },
        },
        local: { ...e('ready'), accounts: { ARS: e((over.ars ?? 'ready') as FeatureReportEntry['state']) } },
        card: e((over.card ?? 'ready') as FeatureReportEntry['state']),
    }
}

describe('isProviderVerified: the check mark beside the own name', () => {
    it('is off after the ID check alone, QR payments included', () => {
        expect(isProviderVerified(report({ qr: 'on' }))).toBe(false)
    })

    it('is on once one provider account works', () => {
        expect(isProviderVerified(report({ usd: 'on' }))).toBe(true)
        expect(isProviderVerified(report({ ars: 'on' }))).toBe(true)
        // an account the report lists by no currency (COP) turns the feature on
        expect(isProviderVerified(report({ bank: 'on' }))).toBe(true)
    })

    it('is on once the card is available', () => {
        expect(isProviderVerified(report({ card: 'on' }))).toBe(true)
    })

    it('is off while accounts and the card wait or were refused', () => {
        expect(isProviderVerified(report({ usd: 'setting_up', ars: 'refused', card: 'pending' }))).toBe(false)
    })

    it('is off without a report', () => {
        expect(isProviderVerified(undefined)).toBe(false)
    })
})
