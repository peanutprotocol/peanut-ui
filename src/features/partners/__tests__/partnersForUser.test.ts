import type { CapabilityRoute, FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { partnersForUser } from '../partnersForUser'

const on: FeatureReportEntry = { state: 'on' }
const notOffered: FeatureReportEntry = { state: 'refused', reason: 'local_residence_unsupported', offered: false }

const report = (parts: Partial<FeatureReport>): FeatureReport => ({
    qr: { state: 'pending' },
    local: { state: 'pending', accounts: {} },
    bank: { state: 'pending', accounts: {} },
    card: { state: 'pending' },
    ...parts,
})

const pixRoute = (provider: string, state = 'ready', operation = 'deposit') =>
    ({ provider, state, operation, method: 'PIX_BR' }) as unknown as CapabilityRoute

describe('partnersForUser', () => {
    it('puts Manteca first for a resident of Argentina, then Bridge and the card', () => {
        const result = partnersForUser({
            report: report({
                qr: { ...on, provider: 'manteca' },
                local: { ...on, provider: 'manteca', accounts: { ARS: { ...on, provider: 'manteca' } } },
                bank: { ...on, provider: 'bridge', accounts: { USD: { ...on, provider: 'bridge' } } },
                card: { ...on, provider: 'rain' },
            }),
            routes: [],
            residenceIso2: 'AR',
        })
        expect(result.active).toEqual(['manteca-ar', 'bridge-row', 'third-national'])
        expect(result.others).toEqual(['avenia-br', 'rhino'])
    })

    it('puts Avenia first for a resident of Brazil, from the Pix route and the QR entry', () => {
        const result = partnersForUser({
            report: report({
                qr: { ...on, provider: 'avenia' },
                local: {
                    state: 'refused',
                    reason: 'local_served_elsewhere',
                    accounts: { BRL: { state: 'refused', reason: 'local_served_elsewhere' } },
                },
                bank: { ...on, provider: 'bridge', accounts: { USD: { ...on, provider: 'bridge' } } },
                card: { ...on, provider: 'rain' },
            }),
            routes: [pixRoute('avenia'), pixRoute('avenia', 'ready', 'withdraw')],
            residenceIso2: 'br',
        })
        expect(result.active).toEqual(['avenia-br', 'bridge-row', 'third-national'])
        expect(result.others).toEqual(['manteca-ar', 'rhino'])
    })

    it('puts Bridge Europe first for a resident of the EEA, even when Argentine QR is offered', () => {
        const result = partnersForUser({
            report: report({
                qr: { state: 'ready', action: 'activate', provider: 'manteca' },
                local: { ...notOffered, accounts: { ARS: notOffered, BRL: notOffered } },
                bank: {
                    ...on,
                    provider: 'bridge',
                    accounts: { EUR: { ...on, provider: 'bridge' }, USD: { ...on, provider: 'bridge' } },
                },
                card: { ...on, provider: 'rain' },
            }),
            routes: [],
            residenceIso2: 'DE',
        })
        expect(result.active).toEqual(['bridge-eea', 'third-national', 'manteca-ar'])
        expect(result.others).toEqual(['avenia-br', 'rhino'])
    })

    it('names nothing a residence does not offer, and lists that partner with the others', () => {
        const result = partnersForUser({
            report: report({
                qr: { ...on, provider: 'manteca' },
                card: { state: 'refused', reason: 'residence', offered: false, provider: 'rain' },
            }),
            routes: [pixRoute('avenia', 'refused')],
            residenceIso2: 'AR',
        })
        expect(result.active).toEqual(['manteca-ar'])
        expect(result.others).toEqual(['bridge-row', 'third-national', 'avenia-br', 'rhino'])
    })

    it("names Manteca's Brazilian entity only where it serves the user's Pix", () => {
        const result = partnersForUser({ report: report({}), routes: [pixRoute('manteca')], residenceIso2: 'AR' })
        expect(result.active).toEqual(['manteca-br'])
        expect(result.others).not.toContain('manteca-br')
    })

    it('lists every partner, with no active one, before the report arrives', () => {
        const result = partnersForUser({ report: undefined, routes: undefined, residenceIso2: 'BR' })
        expect(result.active).toEqual([])
        expect(result.others).toEqual(['avenia-br', 'bridge-row', 'third-national', 'manteca-ar', 'rhino'])
    })

    it('shows the brand-only Bridge record while the residence is not verified', () => {
        const result = partnersForUser({
            report: report({ bank: { ...on, provider: 'bridge', accounts: {} } }),
            routes: [],
            residenceIso2: null,
        })
        expect(result.active).toEqual(['bridge'])
        expect(result.others).not.toContain('bridge')
    })
})
