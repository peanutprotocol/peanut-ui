import { act, renderHook } from '@testing-library/react'
import type { CapabilityRoute, FeatureReport, NextAction } from '@/types/capabilities'
import { __resetBridgeTosAcceptedForTests, markBridgeTosAccepted } from '@/hooks/useBridgeTosAccepted'
import { useAddMoneyReadiness, useArsLeadsAddMoney } from '../useAddMoneyReadiness'

const mockGateFor = jest.fn()
const mockQuery = jest.fn()
let mockReport: FeatureReport | undefined
let mockRoutes: CapabilityRoute[] | undefined
let mockNextActions: NextAction[] | undefined
let mockUserId: string | undefined
let mockOneShot: boolean
let mockStandingEnabled: boolean

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: mockUserId ? { user: { userId: mockUserId }, identityVerification: { oneShot: mockOneShot } } : undefined,
        userId: mockUserId,
    }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        gateFor: mockGateFor,
        capabilities: { features: mockReport, routes: mockRoutes, nextActions: mockNextActions },
        isLoading: false,
    }),
}))
let mockResidence: string[] = ['PT']
jest.mock('@/features/deposit-accounts/useResidenceIso2s', () => ({ useResidenceIso2s: () => mockResidence }))
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({
    useDepositAccountsEnabled: () => mockStandingEnabled,
}))
jest.mock('@tanstack/react-query', () => ({ useQuery: (...args: unknown[]) => mockQuery(...args) }))

beforeEach(() => {
    __resetBridgeTosAcceptedForTests()
    mockResidence = ['PT']
    mockStandingEnabled = true
    mockUserId = 'current-owner'
    mockOneShot = false
    mockReport = undefined
    mockRoutes = undefined
    mockNextActions = undefined
    mockGateFor.mockReset().mockReturnValue({ kind: 'not-offered' })
    mockQuery.mockReset().mockReturnValue({ data: { accounts: [], unavailable: [] }, isLoading: false, isError: false })
})

it('uses an owner-scoped account query and opens the picker when no profile is available', () => {
    mockUserId = undefined
    const { result } = renderHook(() => useAddMoneyReadiness(true))
    expect(mockQuery).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }))
    expect(result.current.entry).toBe('picker')
})

it('keeps a pending EUR report out of the drawer even if the rail says ready', () => {
    mockGateFor.mockImplementation((_: string, scope: { railId: string }) =>
        ['bridge.sepa_eu', 'bridge.ach_us'].includes(scope.railId) ? { kind: 'ready' } : { kind: 'not-offered' }
    )
    mockReport = {
        bank: { state: 'on', accounts: { EUR: { state: 'setting_up' } } },
        local: { state: 'ready', accounts: {} },
        card: { state: 'ready' },
        qr: { state: 'ready' },
    }
    mockQuery.mockReturnValue({
        data: {
            accounts: [{ railId: 'bridge.sepa_eu', status: 'active', instructions: { iban: 'PT123' } }],
            unavailable: [],
        },
        isLoading: false,
        isError: false,
    })
    const { result } = renderHook(() => useAddMoneyReadiness(true))

    expect(mockQuery).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['deposit-accounts', 'current-owner'] }))
    expect(result.current.ready.account).toEqual([])
    expect(result.current.ready.transfer).toEqual(['USD'])
    // the pending EUR is not a ready account; the ready USD transfer sits behind the one bank row
    expect(result.current.pickerMethods).toEqual(['bank', 'crypto'])
})

it('requires transfer coordinates before calling a held COP account usable', () => {
    mockGateFor.mockImplementation((_: string, scope: { railId: string }) =>
        scope.railId === 'bridge.bank_transfer_co' ? { kind: 'ready' } : { kind: 'not-offered' }
    )
    mockQuery.mockReturnValue({
        data: {
            accounts: [{ railId: 'bridge.bank_transfer_co', status: 'active', instructions: { bankName: 'Bank' } }],
            unavailable: [],
        },
        isLoading: false,
        isError: false,
    })
    const { result, rerender } = renderHook(() => useAddMoneyReadiness(true))

    expect(result.current.entry).toBe('picker')
    mockQuery.mockReturnValue({
        data: {
            accounts: [
                {
                    railId: 'bridge.bank_transfer_co',
                    status: 'active',
                    // Bridge gives a COP account no payment reference
                    instructions: { breBKey: 'key' },
                },
            ],
            unavailable: [],
        },
        isLoading: false,
        isError: false,
    })
    rerender()
    expect(result.current.entry).toBe('drawer')
    expect(result.current.ready.account).toEqual(['COP'])
})

it('does not offer a pending provider preview even if the rail and exact report still say on', () => {
    mockGateFor.mockImplementation((_: string, scope: { railId: string }) =>
        scope.railId === 'bridge.ach_us' ? { kind: 'ready' } : { kind: 'not-offered' }
    )
    mockReport = {
        bank: { state: 'on', accounts: { USD: { state: 'on' } } },
        local: { state: 'ready', accounts: {} },
        card: { state: 'ready' },
        qr: { state: 'ready' },
    }
    mockQuery.mockReturnValue({
        data: { accounts: [], unavailable: [{ railId: 'bridge.ach_us', cause: 'review-pending' }] },
        isLoading: false,
        isError: false,
    })
    const { result } = renderHook(() => useAddMoneyReadiness(true))
    expect(result.current.entry).toBe('picker')
    expect(result.current.ready.transfer).toEqual([])
    expect(result.current.topUpGates.ACH_US).toEqual({ kind: 'pending' })
})

it('keeps a one-shot currency out of the drawer until its exact feature is on', () => {
    mockOneShot = true
    mockGateFor.mockImplementation((_: string, scope: { railId: string }) =>
        scope.railId === 'bridge.ach_us' ? { kind: 'ready' } : { kind: 'not-offered' }
    )
    const { result, rerender } = renderHook(() => useAddMoneyReadiness(true))
    expect(result.current.ready.transfer).toEqual([])
    expect(result.current.topUpGates.ACH_US).toEqual({ kind: 'needs-enrollment' })
    mockReport = {
        bank: { state: 'on', accounts: { USD: { state: 'on' } } },
        local: { state: 'ready', accounts: {} },
        card: { state: 'ready' },
        qr: { state: 'ready' },
    }
    rerender()
    expect(result.current.entry).toBe('drawer')
    expect(result.current.ready.transfer).toEqual(['USD'])
})

it('does not read or use cached standing accounts when disabled', () => {
    mockStandingEnabled = false
    mockGateFor.mockReturnValue({ kind: 'ready' })
    mockQuery.mockReturnValue({
        data: {
            accounts: [{ railId: 'bridge.sepa_eu', status: 'active', instructions: { iban: 'PT123' } }],
            unavailable: [],
        },
        isLoading: true,
        isError: false,
    })
    const { result } = renderHook(() => useAddMoneyReadiness(true))
    expect(mockQuery).toHaveBeenCalledWith(expect.objectContaining({ enabled: false, staleTime: 300000 }))
    expect(result.current.ready.account).toEqual([])
    expect(result.current.isLoading).toBe(false)
})

// Pix leads Home's Add drawer only on a Pix deposit route on Avenia (Aleks, 2026-11-12 and 2026-11-14).
// The route goes through the real rule (`pixDepositOffered`).
const pixDeposit = (route: Partial<CapabilityRoute>) =>
    [{ operation: 'deposit', method: 'PIX_BR', provider: 'avenia', state: 'ready', ...route }] as CapabilityRoute[]
const residencePaused = { code: 'residence_paused', userMessage: 'Deposits and withdrawals are paused where you live.' }

it('reads the Brazil pause from the Pix deposit route and keeps Pix off the Add lists while it is paused', () => {
    mockRoutes = pixDeposit({ provider: null, state: 'paused', reason: residencePaused })
    const { result, rerender } = renderHook(() => useAddMoneyReadiness(true))
    expect(result.current.brazilPaused).toBe(true)
    expect(result.current.ready.pix).toEqual([])

    mockRoutes = pixDeposit({ state: 'ready' })
    rerender()
    expect(result.current.brazilPaused).toBe(false)
    expect(result.current.pickerMethods[0]).toBe('pix')
})

it('leads with Pix while Avenia is setting up or reviewing: the first tap is the setup', () => {
    mockRoutes = pixDeposit({ state: 'action_required' })
    const { result } = renderHook(() => useAddMoneyReadiness(true))
    expect(result.current.pickerMethods[0]).toBe('pix')
    // a route offered before verification is not a ready top-up: a new user still lands on the picker
    expect(result.current.entry).toBe('picker')
})

it('keeps Pix on offer through an outage of Avenia: the Pix page shows the outage itself', () => {
    mockRoutes = pixDeposit({
        state: 'paused',
        reason: { code: 'provider_paused', userMessage: 'This is paused for a moment. Try again soon.' },
    })
    const { result } = renderHook(() => useAddMoneyReadiness(true))
    expect(result.current.brazilPaused).toBe(false)
    expect(result.current.pickerMethods[0]).toBe('pix')
})

// The pause names no provider outside a provider's rollout, and the provider inside it for a resident not on its allowed list
it.each<CapabilityRoute['provider']>([null, 'avenia'])(
    'offers no Pix row to a resident under the Brazil pause, route provider %s (Aleks, 2026-11-14)',
    (provider) => {
        mockRoutes = pixDeposit({ provider, state: 'paused', reason: residencePaused })
        const { result } = renderHook(() => useAddMoneyReadiness(true))
        expect(result.current.brazilPaused).toBe(true)
        expect(result.current.pickerMethods).not.toContain('pix')
    }
)

// Aleks, 2026-11-14: every user outside Brazil has a Manteca Pix route; they find BRL in the bank list
it.each<[string, Partial<CapabilityRoute>]>([
    ['a Manteca route', { provider: 'manteca', state: 'action_required' }],
    ['a refused route', { provider: null, state: 'refused' }],
])('offers no Pix row on %s', (_name, route) => {
    mockRoutes = pixDeposit(route)
    const { result } = renderHook(() => useAddMoneyReadiness(true))
    expect(result.current.ready.pix).toEqual([])
    expect(result.current.pickerMethods).not.toContain('pix')
})

// The owner, 15 Nov: the picker offers Pix by the same rule as the drawer, from the route and the residence
it.each<[string, string[], Partial<CapabilityRoute>, boolean]>([
    [
        'a resident of Brazil whose Manteca route waits for its first use',
        ['BR'],
        { provider: 'manteca', state: 'action_required' },
        true,
    ],
    ['a user outside Brazil on the same route', ['PT'], { provider: 'manteca', state: 'action_required' }, false],
    ['a resident of Brazil whose route is refused', ['BR'], { provider: null, state: 'refused' }, false],
    [
        'a resident of Brazil under the Brazil pause',
        ['BR'],
        { provider: null, state: 'paused', reason: residencePaused },
        false,
    ],
])('the picker offers Pix to %s: %s', (_name, residence, route, offered) => {
    mockResidence = residence
    mockRoutes = pixDeposit(route)
    const { result } = renderHook(() => useAddMoneyReadiness(false))
    expect(result.current.pickerMethods.includes('pix')).toBe(offered)
})

// The owner, 24 Nov (TASK-25350): the API sends no peso route, so the ARS row reads the peso top-up's gate
const arsGate = (gate: { kind: string }) =>
    mockGateFor.mockImplementation((_: string, scope: { railId: string }) =>
        scope.railId === 'manteca.bank_transfer_ar' ? gate : { kind: 'not-offered' }
    )

it('leads with ARS on a ready peso top-up, and the user is returning', () => {
    mockResidence = ['AR']
    arsGate({ kind: 'ready' })
    const { result } = renderHook(() => useAddMoneyReadiness(true))
    expect(result.current.ready.ars).toEqual(['ARS'])
    expect(result.current.ready.transfer).toEqual([])
    expect(result.current.pickerMethods[0]).toBe('ars')
    expect(result.current.entry).toBe('drawer')
})

it.each(['needs-identity', 'needs-enrollment', 'accept-tos', 'pending', 'waiting-on-provider', 'fixable-rejection'])(
    'offers the ARS row to a resident whose peso gate is %s: the flow takes them through the step',
    (kind) => {
        mockResidence = ['AR']
        arsGate({ kind })
        const { result } = renderHook(() => useAddMoneyReadiness(false))
        expect(result.current.pickerMethods[0]).toBe('ars')
        expect(result.current.ready.ars).toEqual([])
        expect(result.current.entry).toBe('picker')
    }
)

it.each(['loading', 'blocked-rejection', 'restart-identity'])('offers no ARS row while the peso gate is %s', (kind) => {
    mockResidence = ['AR']
    arsGate({ kind })
    const { result } = renderHook(() => useAddMoneyReadiness(false))
    expect(result.current.pickerMethods).not.toContain('ars')
})

it('offers no ARS row to a resident of another country, whatever the gate says', () => {
    mockResidence = ['BR']
    arsGate({ kind: 'ready' })
    const { result } = renderHook(() => useAddMoneyReadiness(false))
    expect(result.current.pickerMethods).not.toContain('ars')
    expect(result.current.ready.ars).toEqual([])
})

// The owner, 25 Nov (Release 170.2): the bank hub leaves pesos out where ARS already leads the Add list, so
// its answer must be the picker's, for every gate and residence, without reading the accounts
describe('useArsLeadsAddMoney', () => {
    it.each([
        ['AR', 'ready'],
        ['AR', 'needs-identity'],
        ['AR', 'pending'],
        ['AR', 'loading'],
        ['AR', 'blocked-rejection'],
        ['AR', 'restart-identity'],
        ['BR', 'ready'],
        ['PT', 'needs-identity'],
    ])('answers as the picker does for a resident of %s whose peso gate is %s', (residence, kind) => {
        mockResidence = [residence]
        arsGate({ kind })
        const picker = renderHook(() => useAddMoneyReadiness(false)).result.current.pickerMethods[0] === 'ars'
        mockQuery.mockClear()
        const { result } = renderHook(() => useArsLeadsAddMoney())
        expect(result.current).toBe(picker)
        expect(mockQuery).not.toHaveBeenCalled()
    })

    it('says yes for a resident of Argentina with an open peso gate', () => {
        mockResidence = ['AR']
        arsGate({ kind: 'needs-identity' })
        expect(renderHook(() => useArsLeadsAddMoney()).result.current).toBe(true)
    })
})

// TASK-25133: the rows read the six words from the report and the held accounts
describe('the row states', () => {
    beforeEach(() => {
        mockReport = {
            bank: { state: 'setting_up', accounts: { USD: { state: 'setting_up' }, EUR: { state: 'setting_up' } } },
            local: { state: 'ready', accounts: {} },
            card: { state: 'ready' },
            qr: { state: 'on' },
        }
    })

    it('reads a held active account as working although its currency still sets up', () => {
        mockQuery.mockReturnValue({
            data: { accounts: [{ railId: 'bridge.sepa_eu', status: 'active', instructions: { iban: 'PT123' } }] },
            isLoading: false,
            isError: false,
        })
        const { result } = renderHook(() => useAddMoneyReadiness(false))
        expect(result.current.rows.bank).toEqual({ kind: 'works' })
    })

    it('takes the ID check as passed where the screen says so, before the user is read again', () => {
        mockReport = {
            ...mockReport!,
            bank: { state: 'action_required', action: 'verify', accounts: {} },
        }
        expect(renderHook(() => useAddMoneyReadiness(false)).result.current.rows.bank).toEqual({
            kind: 'before-id-check',
        })
        expect(renderHook(() => useAddMoneyReadiness(false, true, true)).result.current.rows.bank).toEqual({
            kind: 'not-asked',
        })
    })

    it('moves only the confirmed accept-tos key to getting_ready and keeps distinct SEPA v2 terms actionable', () => {
        mockNextActions = [
            { key: 'accept-tos', kind: 'accept-tos', purpose: 'unlock-bridge' },
            { key: 'accept-tos:sepa', kind: 'accept-tos', purpose: 'unlock-bridge-sepa' },
        ]
        mockReport = {
            ...mockReport!,
            bank: {
                state: 'action_required',
                action: 'accept-tos',
                accounts: { USD: { state: 'action_required', action: 'accept-tos' } },
            },
        }
        const { result, rerender } = renderHook(() => useAddMoneyReadiness(false, true, true))
        expect(result.current.rows.bank).toEqual({
            kind: 'status',
            word: 'action_needed',
            actionSummary: 'acceptTerms',
            actionCurrency: 'USD',
            actionKey: 'accept-tos',
        })

        act(() => markBridgeTosAccepted('current-owner', 'accept-tos'))
        expect(result.current.rows.bank).toEqual({ kind: 'status', word: 'getting_ready' })

        // If EUR still needs separate SEPA v2 terms, the bank row stays action_needed
        mockReport = {
            ...mockReport!,
            bank: {
                state: 'action_required',
                action: 'accept-tos',
                accounts: {
                    USD: { state: 'action_required', action: 'accept-tos' },
                    EUR: { state: 'action_required', action: 'accept-tos:sepa' },
                },
            },
        }
        rerender()
        expect(result.current.rows.bank).toEqual({
            kind: 'status',
            word: 'action_needed',
            actionSummary: 'acceptTerms',
            actionCurrency: 'EUR',
            actionKey: 'accept-tos:sepa',
        })
    })

    it('polls deposit-accounts only when pollWhileWaiting is opted in and an account is still setting up', () => {
        renderHook(() => useAddMoneyReadiness(false, true, true, false))
        expect(mockQuery.mock.calls.at(-1)?.[0].refetchInterval).toBe(false)

        renderHook(() => useAddMoneyReadiness(false, true, true, true))
        const intervalFn = mockQuery.mock.calls.at(-1)?.[0].refetchInterval as () => number | false
        expect(typeof intervalFn).toBe('function')
        expect(intervalFn()).toBe(3_000)
    })

    it('switches ARS from getting_ready to available when Manteca enables, and stops polling', () => {
        mockResidence = ['AR']
        mockGateFor.mockImplementation((_: string, scope: { railId: string }) =>
            scope.railId === 'manteca.bank_transfer_ar' ? { kind: 'pending' } : { kind: 'not-offered' }
        )
        mockReport = {
            bank: { state: 'ready', accounts: {} },
            local: { state: 'setting_up', accounts: { ARS: { state: 'setting_up', offered: true } } },
            card: { state: 'ready' },
            qr: { state: 'on' },
        }

        const { result, rerender } = renderHook(() => useAddMoneyReadiness(true, true, true, true))
        expect(result.current.pickerMethods).toEqual(['ars', 'bank', 'crypto'])
        expect(result.current.rows.ars).toEqual({ word: 'getting_ready', beforeIdCheck: false })
        const intervalFn = mockQuery.mock.calls.at(-1)?.[0].refetchInterval as () => number | false
        expect(intervalFn()).toBe(3_000)

        mockGateFor.mockImplementation((_: string, scope: { railId: string }) =>
            scope.railId === 'manteca.bank_transfer_ar' ? { kind: 'ready' } : { kind: 'not-offered' }
        )
        mockReport = {
            ...mockReport,
            local: { state: 'on', accounts: { ARS: { state: 'on', offered: true } } },
        }
        rerender()
        expect(result.current.rows.ars).toEqual({ word: 'available', beforeIdCheck: false })
        expect(result.current.arsRefused).toBe(false)
        expect(intervalFn()).toBe(false)
    })

    it('never shows getting_ready for a FAILED ARS rail and keeps the row visible via arsRefused', () => {
        mockResidence = ['AR']
        mockGateFor.mockImplementation((_: string, scope: { railId: string }) =>
            scope.railId === 'manteca.bank_transfer_ar'
                ? { kind: 'blocked-rejection', userMessage: null }
                : { kind: 'not-offered' }
        )
        mockReport = {
            bank: { state: 'ready', accounts: {} },
            local: {
                state: 'refused',
                accounts: { ARS: { state: 'refused', offered: true, action: 'contact-support' } },
            },
            card: { state: 'ready' },
            qr: { state: 'on' },
        }

        const { result } = renderHook(() => useAddMoneyReadiness(true, true, true, true))
        expect(result.current.arsRefused).toBe(true)
        expect(result.current.rows.ars).toEqual({ word: 'not_approved', beforeIdCheck: false })
        expect(result.current.rows.ars.word).not.toBe('getting_ready')
        const intervalFn = mockQuery.mock.calls.at(-1)?.[0].refetchInterval as () => number | false
        expect(intervalFn()).toBe(false)
    })

    it('never shows getting_ready for a FAILED Pix rail and keeps the row visible via pixRefused', () => {
        mockResidence = ['BR']
        mockRoutes = pixDeposit({
            provider: null,
            state: 'refused',
            reason: { code: 'provider_setup_failed', userMessage: 'Setup failed.' },
        })
        mockReport = {
            bank: { state: 'ready', accounts: {} },
            local: {
                state: 'refused',
                accounts: { BRL: { state: 'refused', offered: true, action: 'contact-support' } },
            },
            card: { state: 'ready' },
            qr: { state: 'on' },
        }

        const { result } = renderHook(() => useAddMoneyReadiness(true, true, true, true))
        expect(result.current.pixRefused).toBe(true)
        expect(result.current.rows.pix).toEqual({ word: 'not_approved', beforeIdCheck: false })
        expect(result.current.rows.pix.word).not.toBe('getting_ready')
    })

    it('keeps residence-unsupported refusals hidden (offered: false)', () => {
        mockResidence = ['BR']
        mockRoutes = pixDeposit({
            provider: null,
            state: 'refused',
            reason: { code: 'residence_not_served', userMessage: 'Not served.' },
        })
        mockReport = {
            bank: { state: 'ready', accounts: {} },
            local: {
                state: 'refused',
                accounts: { BRL: { state: 'refused', offered: false, reason: 'local_residence_unsupported' } },
            },
            card: { state: 'ready' },
            qr: { state: 'on' },
        }

        const { result } = renderHook(() => useAddMoneyReadiness(true, true, true, false))
        expect(result.current.pixRefused).toBe(false)
    })
})
