import { renderHook } from '@testing-library/react'
import { useBankChipFor, useBankEntryFor, useBankRows } from '@/hooks/useBankRows'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import type { CapabilityRoute, UserCapabilities } from '@/types/capabilities'
import { LOCAL_SERVED_ELSEWHERE_REASON } from '@/features/kyc-features/report'

let mockCapabilities: UserCapabilities
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ capabilities: mockCapabilities, nextActions: mockCapabilities.nextActions }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'fixture-user' }, residence: { declared: { country: 'PT' } } } }),
}))
jest.mock('@/utils/native-platform', () => ({ useHydrationSnapshot: () => null }))

beforeEach(() => {
    mockCapabilities = withFeatureReport({ rails: [], nextActions: [], restrictions: [] })
})

describe('bank rows render the report account entries', () => {
    it('reads Processing only for the accounts the report is setting up', () => {
        mockCapabilities.features!.bank.accounts = {
            EUR: { state: 'setting_up' },
            USD: { state: 'setting_up' },
            MXN: { state: 'ready' },
        }
        const { result } = renderHook(() => useBankRows())
        expect(
            result.current.rows
                .filter((row) => ['sepa', 'usd', 'mxn'].includes(row.labelKey))
                .map((row) => [row.labelKey, row.chip])
        ).toEqual([
            ['sepa', 'processing'],
            ['usd', 'processing'],
            ['mxn', 'unlock'],
        ])
    })

    it('a refused account reads Not available, never Processing, even while the bank feature is setting up', () => {
        mockCapabilities.features!.bank = {
            state: 'setting_up',
            accounts: { USD: { state: 'refused', reason: 'account_unavailable_in_residence' }, EUR: { state: 'on' } },
        }
        const { result } = renderHook(() => useBankRows())
        const usd = result.current.rows.find((row) => row.labelKey === 'usd')!
        expect(usd).toMatchObject({ chip: 'notAvailable', unavailableBecause: 'account-residence' })
        expect(usd.chip).not.toBe('processing')
        expect(usd.regionPath).toBeUndefined()
        expect(result.current.rows.find((row) => row.labelKey === 'sepa')?.chip).toBe('active')
    })

    it('reads local accounts independently of bank accounts and exposes their exact entries', () => {
        mockCapabilities.features!.local.accounts = { BRL: { state: 'ready' }, ARS: { state: 'setting_up' } }
        const { result } = renderHook(() => ({
            rows: useBankRows().rows,
            chipFor: useBankChipFor(),
            entryFor: useBankEntryFor(),
        }))
        expect(result.current.chipFor('brl')).toBe('unlock')
        expect(result.current.chipFor('ars')).toBe('processing')
        expect(result.current.entryFor('ars')).toBe(mockCapabilities.features!.local.accounts.ARS)
        expect(result.current.rows.find((row) => row.labelKey === 'ars')?.chip).toBe('processing')
    })

    it('keeps on, attention, ready and unknown entries distinct', () => {
        mockCapabilities.nextActions = [{ key: 'restart', kind: 'restart-identity', purpose: 'country_not_supported' }]
        mockCapabilities.features!.bank = {
            state: 'on',
            accounts: { EUR: { state: 'action_required', action: 'restart' }, USD: { state: 'ready' } },
        }
        const { result, rerender } = renderHook(() => useBankRows())
        expect(result.current.rows.find((row) => row.labelKey === 'sepa')?.chip).toBe('attention')
        expect(result.current.rows.find((row) => row.labelKey === 'usd')?.chip).toBe('unlock')
        mockCapabilities = { rails: [], nextActions: [], restrictions: [] }
        rerender()
        expect(result.current.rows.every((row) => row.chip === 'processing')).toBe(true)
    })
})

// The API refuses the local feature to a resident of Brazil (`local_residence_unsupported`) and serves
// their Pix through the route (Avenia): the BRL row reads the route, never the refused local account.
describe('the BRL row reads the Pix route', () => {
    const pixRoute = (step: Partial<CapabilityRoute>): CapabilityRoute => ({
        operation: 'deposit',
        method: 'PIX_BR',
        provider: 'avenia',
        state: 'ready',
        candidates: [],
        ...step,
    })
    const brazilResident = (reason = 'local_residence_unsupported') => {
        mockCapabilities.features!.local = {
            state: 'refused',
            reason,
            accounts: { BRL: { state: 'refused', reason } },
        }
    }
    const brl = () => renderHook(() => useBankRows()).result.current.rows.find((row) => row.labelKey === 'brl')

    it.each(['residence_unresolved', 'residence_address_in_review'])(
        'keeps a BRL address blocker visible beside Avenia: %s',
        (reason) => {
            mockCapabilities.features!.local = { state: 'setting_up', reason, accounts: {} }
            mockCapabilities.routes = [pixRoute({ state: 'ready' })]
            expect(brl()).toMatchObject({ currency: 'BRL', chip: 'processing' })
        }
    )

    // a refused Pix route keeps the row, closed for its own reason, which its drawer says; never the
    // residence rule. A refused route names no provider, so Home shows no Pix row either.
    it.each(['provider_unavailable', 'rollout_closed', 'provider_setup_failed', 'residence_not_served'])(
        'keeps the row, closed for the route reason (%s), not as a residence refusal',
        (code) => {
            brazilResident()
            mockCapabilities.routes = [
                pixRoute({ provider: null, state: 'refused', reason: { code, userMessage: '' } }),
            ]
            expect(brl()).toMatchObject({ chip: 'notAvailable', unavailableBecause: 'pix-route' })
        }
    )

    // TASK-25440: nobody refused a user whose residence the route does not serve
    it.each([
        ['residence_not_served', 'not_available'],
        ['provider_setup_failed', 'not_approved'],
    ])('reads a route refused with %s as %s on the row', (code, word) => {
        mockCapabilities.routes = [pixRoute({ provider: null, state: 'refused', reason: { code, userMessage: '' } })]
        expect(brl()).toMatchObject({ word, chip: 'notAvailable', unavailableBecause: 'pix-route' })
    })

    // Aleks, 2026-11-12: a route on Avenia puts Pix first in Home's Add money drawer, so the bank lists
    // must not repeat it; the route's entry still feeds the BRL entry
    it('drops the row for a route on Avenia, where the refused local account alone reads closed', () => {
        brazilResident()
        expect(brl()).toMatchObject({ chip: 'notAvailable', unavailableBecause: 'residence' })

        mockCapabilities.routes = [pixRoute({ state: 'ready' })]
        expect(brl()).toBeUndefined()
    })

    // the API's answer for a resident of Brazil: another entry, the Pix route, serves the residence
    it('reads a local refusal because another entry serves the residence like the residence one', () => {
        brazilResident(LOCAL_SERVED_ELSEWHERE_REASON)
        expect(brl()).toMatchObject({ chip: 'notAvailable', unavailableBecause: 'residence' })

        mockCapabilities.routes = [pixRoute({ state: 'ready' })]
        expect(brl()).toBeUndefined()
    })

    it.each<[string, Partial<CapabilityRoute>]>([
        ['the account its first use opens', { state: 'action_required', action: 'activate' }],
        ['our identity check', { state: 'action_required', action: 'verify' }],
        ['the provider review', { state: 'pending', reason: { code: 'provider_reviewing', userMessage: '' } }],
        // the Pix page shows the outage itself
        ['an outage of Avenia', { state: 'paused', reason: { code: 'provider_paused', userMessage: '' } }],
    ])('drops the row on %s on Avenia too: the drawer has Pix', (_name, step) => {
        brazilResident()
        mockCapabilities.routes = [pixRoute(step)]
        expect(brl()).toBeUndefined()
    })

    // The Brazil pause names no provider outside a provider's rollout, and the provider inside it for a
    // resident not on its allowed list: no Pix row on Home, no BRL row here
    it.each([null, 'avenia'] as const)('drops the row under the Brazil pause (route provider %s)', (provider) => {
        brazilResident()
        mockCapabilities.routes = [
            pixRoute({ provider, state: 'paused', reason: { code: 'residence_paused', userMessage: '' } }),
        ]
        expect(brl()).toBeUndefined()
    })

    // Aleks, 2026-11-14: a user outside Brazil, whose Pix is Manteca's, has no Pix row on Home and keeps
    // the row as it was before that row: the unlock intent on Accounts, the Pix page from Add money
    it.each<[string, Partial<CapabilityRoute>, string]>([
        ['its first use', { state: 'action_required', action: 'activate' }, 'unlock'],
        ['our identity check', { state: 'action_required', action: 'verify' }, 'unlock'],
        ['its review', { state: 'pending', reason: { code: 'provider_reviewing', userMessage: '' } }, 'processing'],
        ['an outage', { state: 'paused', reason: { code: 'provider_paused', userMessage: '' } }, 'processing'],
    ])('keeps the row for a Manteca route at %s, with the step it reads', (_name, step, chip) => {
        mockCapabilities.routes = [pixRoute({ provider: 'manteca', ...step })]
        expect(brl()).toMatchObject({ chip, regionPath: 'latam', corridor: 'PIX_BR' })
        expect(brl()?.href).toBeUndefined()
    })

    it('keeps the row for a ready Manteca route, as an active account', () => {
        mockCapabilities.routes = [pixRoute({ provider: 'manteca', state: 'ready' })]
        expect(brl()).toMatchObject({ chip: 'active', corridor: 'PIX_BR' })
    })

    // Avenia relies on our verification: the account its first use opens is the BRL entry's Set up
    it("reads Avenia's first use as the BRL entry's Set up", () => {
        brazilResident()
        mockCapabilities.routes = [pixRoute({ state: 'action_required', action: 'activate' })]
        expect(renderHook(() => useBankEntryFor()).result.current('brl')).toEqual({
            state: 'ready',
            action: 'activate',
        })
    })

    it('keeps the report for the other rows, and for BRL when the API sends no Pix route', () => {
        mockCapabilities.features!.local.accounts = { BRL: { state: 'on' }, ARS: { state: 'refused' } }
        mockCapabilities.routes = [pixRoute({ state: 'ready', operation: 'pay' })]
        const { result } = renderHook(() => useBankRows())
        expect(result.current.rows.find((row) => row.labelKey === 'brl')?.chip).toBe('active')
        expect(result.current.rows.find((row) => row.labelKey === 'ars')?.chip).toBe('notAvailable')
    })

    // a provider's outage pauses the route for everyone; the Brazil pause takes the row away instead
    it('reads a paused Manteca route as Paused, and keeps the row waiting', () => {
        mockCapabilities.routes = [
            pixRoute({ provider: 'manteca', state: 'paused', reason: { code: 'outage', userMessage: '' } }),
        ]
        expect(brl()).toMatchObject({ chip: 'processing', word: 'paused' })
    })
})

describe('the word on each bank row', () => {
    it('is the status word of the same entry the chip reads', () => {
        mockCapabilities.features!.bank.accounts = {
            EUR: { state: 'setting_up', inReview: true },
            USD: { state: 'on' },
            MXN: { state: 'ready', offered: false },
        }
        mockCapabilities.features!.local.accounts = { ARS: { state: 'pending' }, BRL: { state: 'refused' } }
        const { result } = renderHook(() => useBankRows())
        expect(Object.fromEntries(result.current.rows.map((row) => [row.labelKey, row.word]))).toEqual({
            sepa: 'under_review',
            usd: 'available',
            mxn: 'not_available',
            ars: null,
            brl: 'not_approved',
        })
    })
})
