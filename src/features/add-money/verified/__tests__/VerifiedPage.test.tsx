import type { ReactNode } from 'react'
import { act, fireEvent, screen } from '@testing-library/react'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import type { FollowUpStep } from '@/features/paperwork-verification/followUps'
import type { FeatureReport, FeatureReportEntry, NextAction } from '@/types/capabilities'
import { renderWithIntl } from '@/test-utils/intl'
import { resetBankReadyReminder } from '@/test-utils/bankReadyReminder'
import { markBankReadyShown, markReshowing, shownBankReady } from '../bankReadyReminder'
import { rowReturn } from '../verifiedRows'
import { VerifiedPage } from '../VerifiedPage'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
const mockReplace = jest.fn()
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace }) }))
let mockStatus: string | undefined
let mockFetchUser: jest.Mock | undefined
let mockUserCapabilities: unknown
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'u1', username: 'lena' },
            identityVerification: { status: mockStatus },
            ...(mockUserCapabilities ? { capabilities: mockUserCapabilities } : {}),
        },
        fetchUser: mockFetchUser,
    }),
}))
let mockReport: FeatureReport
let mockNextActions: NextAction[] = []
let mockFollowUps: FollowUpStep[] = []
jest.mock('@/features/paperwork-verification/followUps', () => ({ verifiedFollowUps: () => mockFollowUps }))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: { features: mockReport, routes: [], rails: [], nextActions: mockNextActions },
    }),
}))
const ROWS: { bank: { kind: string; word?: string }; ars: object; pix: object } = {
    bank: { kind: 'works' },
    ars: { word: 'available', beforeIdCheck: false },
    pix: { word: null, beforeIdCheck: false },
}
let mockReadiness: {
    isLoading: boolean
    pickerMethods: string[]
    arsRefused?: boolean
    pixRefused?: boolean
    pixPaused?: boolean
    rows: typeof ROWS
}
jest.mock('../../useAddMoneyReadiness', () => ({ useAddMoneyReadiness: () => mockReadiness }))
jest.mock('../../useWorkingAddMoneyRoute', () => ({
    useWorkingAddMoneyRoute: () => ({ kind: 'pix', href: '/add-money/pix' }),
}))
// the shared Add money rows: here, what the page hands them
const mockList = jest.fn()
jest.mock('../../AddMoneyMethodList', () => ({
    AddMoneyMethodList: (props: { onStep: (subject: string) => void }) => {
        mockList(props)
        return (
            <button type="button" onClick={() => props.onStep('bank')}>
                bank step
            </button>
        )
    },
}))
const mockStart = jest.fn()
jest.mock('@/features/home/useAccountStep', () => ({ useAccountStep: () => ({ start: mockStart, modals: null }) }))
// the `visit` token on the page's url: null on a first visit, set on a return from a row's flow
let mockVisitToken: string | null = null
jest.mock('nuqs', () => ({ useQueryState: () => [mockVisitToken, jest.fn(() => Promise.resolve(null))] }))
jest.mock('@/hooks/useSubmissionWindow', () => ({ markSubmitted: jest.fn() }))
jest.mock('@/features/paperwork-verification/useInsetColor', () => ({ restoreNativeStatusBar: () => {} }))
jest.mock('@/features/paperwork-verification/verifySource', () => ({ currentVerifySource: () => null }))
jest.mock('../VerifiedArt', () => ({ VerifiedArt: () => null }))
jest.mock('@/components/Setup/redesign/shell/SetupShell', () => ({
    SetupShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
jest.mock('@/components/Setup/redesign/shell/SetupScreen', () => ({
    SetupScreen: ({ stageCopy, children }: { stageCopy: ReactNode; children: ReactNode }) => (
        <div>
            {stageCopy}
            {children}
        </div>
    ),
}))
// the chip's check mark, as the page decides it
jest.mock('@/components/Setup/redesign/shell/NameChip', () => ({
    NameChip: ({ verified }: { verified?: boolean }) => (
        <div data-testid="name-chip" data-verified={String(!!verified)} />
    ),
}))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div>loading</div> }))

const capture = posthog.capture as jest.Mock
const on: FeatureReportEntry = { state: 'on' }
const report = (bank: Record<string, FeatureReportEntry>, local: Record<string, FeatureReportEntry> = {}) =>
    ({
        qr: on,
        card: { state: 'ready' },
        bank: { state: 'on', accounts: bank },
        local: { state: 'on', accounts: local },
    }) as FeatureReport
const eventsNamed = (name: string) => capture.mock.calls.filter(([event]) => event === name)

beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    capture.mockClear()
    resetBankReadyReminder()
    markBankReadyShown('u1', [])
    mockStatus = 'verified'
    mockFetchUser = undefined
    mockUserCapabilities = undefined
    mockVisitToken = null
    mockReport = report({ USD: on, EUR: on }, { ARS: on, BRL: on })
    mockReadiness = { isLoading: false, pickerMethods: ['ars', 'bank', 'crypto'], rows: ROWS }
    mockNextActions = []
    mockFollowUps = []
    mockReplace.mockClear()
    mockPush.mockClear()
    mockList.mockClear()
    mockStart.mockClear()
})

const lastList = () => mockList.mock.calls.at(-1)?.[0]

describe('VerifiedPage, after the ID check', () => {
    it('says "ID verified", with no "Verified" alone, and puts the shared rows under it', () => {
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        expect(screen.getByRole('heading', { name: 'ID verified' })).toBeTruthy()
        expect(screen.queryByText('Verified')).toBeNull()
        expect(lastList()).toMatchObject({ identityVerified: true, testIdPrefix: 'verified-method' })
        // the rows come back to this visit: the page with its one-time token
        expect(lastList().returnTo).toMatch(/^\/verified\?visit=\d+$/)
    })

    // one rule for the mark beside the user's own name (isProviderVerified): a working provider account or the card
    it('checks the name chip once one provider account works, never for the ID check or QR alone', () => {
        const view = renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        expect(screen.getByTestId('name-chip')).toHaveAttribute('data-verified', 'true')
        view.unmount()
        mockReport = report({ USD: { state: 'setting_up' } }, { ARS: { state: 'ready' } })
        mockReport = {
            ...mockReport,
            bank: { ...mockReport.bank, state: 'setting_up' },
            local: { ...mockReport.local, state: 'ready' },
        }
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        expect(screen.getByTestId('name-chip')).toHaveAttribute('data-verified', 'false')
    })

    it('hands the rows the way to add money that works, to lead when the bank refused', () => {
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        expect(lastList()).toMatchObject({ workingRoute: 'pix' })
    })

    it('"Not now" goes Home', () => {
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
        expect(mockReplace).toHaveBeenCalledWith('/home')
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_LATER)).toHaveLength(1)
    })

    it("sends each row's state in the values the funnels read, crypto included", () => {
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_SHOWN)[0][1]).toMatchObject({ ars: 'ready', bank: 'ready' })
        lastList().onSelect('crypto')
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_METHOD_TAPPED)[0][1]).toMatchObject({
            method: 'crypto',
            state: 'ready',
        })
    })

    it('a check opened from the card step goes back there, from its rows and from "Not now"', () => {
        renderWithIntl(<VerifiedPage variant="verified" returnTo="/card?step=funding" />)
        expect(lastList()).toMatchObject({ returnTo: '/card?step=funding' })
        fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
        expect(mockReplace).toHaveBeenCalledWith('/card?step=funding')
    })

    it('an "Action needed" bank row starts the step of the bank account that asks for it', () => {
        mockReport = report({ USD: on, EUR: { state: 'action_required', action: 'bridge-tos' } })
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        fireEvent.click(screen.getByRole('button', { name: 'bank step' }))
        expect(mockStart).toHaveBeenCalledWith('EUR')
    })

    it('a bank account refused over its postal code opens its correction, not the USD step', () => {
        mockReport = report({
            USD: { state: 'ready' },
            EUR: { state: 'refused', reason: 'invalid_bank_postal_code', provider: 'bridge' },
        })
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        fireEvent.click(screen.getByRole('button', { name: 'bank step' }))
        expect(mockStart).toHaveBeenCalledWith('EUR')
    })

    it("lists the card's proof of address above the rows, unless the check goes back to a task", () => {
        mockFollowUps = [
            { label: 'cardAddress', note: 'home.pendingTasks.cardAddressDescription', href: '/card' },
            // the bank's document is the bank row's "Action needed", not a row of its own
            { label: 'bankDocument', note: 'kyc.setup.documentDescription' },
        ]
        const view = renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        const followUp = screen.queryByTestId('verify-follow-up-cardAddress')
        expect(screen.queryByTestId('verify-follow-up-bankDocument')).toBeNull()
        view.unmount()
        renderWithIntl(<VerifiedPage variant="verified" returnTo="/card?step=funding" />)
        expect(screen.queryByTestId('verify-follow-up-cardAddress')).toBeNull()
        expect(followUp).not.toBeNull()
    })
})

// Release 171 UX audit F6: the terms row sent the user Home, where no terms card shows during onboarding
describe('VerifiedPage, the bank terms', () => {
    const terms: FollowUpStep = { label: 'bankTerms', note: 'home.pendingTasks.tosDescription' }

    it('while another bank account works, the terms row starts the terms here, never on Home', () => {
        mockReport = report({ USD: { state: 'action_required', action: 'bridge-tos' }, EUR: on })
        mockFollowUps = [terms]
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        fireEvent.click(screen.getByTestId('verify-follow-up-bankTerms'))
        expect(mockStart).toHaveBeenCalledWith('USD')
        expect(mockPush).not.toHaveBeenCalled()
    })

    // Chip on #4364: EUR asks for a document, MXN for the terms; the bank row starts EUR's document
    it("keeps the terms row when the bank row starts another account's step, and opens the terms' account", () => {
        mockNextActions = [
            { key: 'bridge-doc', kind: 'sumsub', purpose: 'unlock-bridge' },
            { key: 'bridge-tos', kind: 'accept-tos', purpose: 'unlock-bridge' },
        ]
        mockReport = report({
            EUR: { state: 'action_required', action: 'bridge-doc' },
            MXN: { state: 'action_required', action: 'bridge-tos' },
        })
        mockReadiness = { ...mockReadiness, rows: { ...ROWS, bank: { kind: 'status', word: 'action_needed' } } }
        mockFollowUps = [terms]
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        fireEvent.click(screen.getByTestId('verify-follow-up-bankTerms'))
        expect(mockStart).toHaveBeenCalledWith('MXN')
        fireEvent.click(screen.getByRole('button', { name: 'bank step' }))
        expect(mockStart).toHaveBeenLastCalledWith('EUR')
    })

    it('asks once: no terms row while the bank row reads "Action needed" and starts them itself', () => {
        mockNextActions = [{ key: 'bridge-tos', kind: 'accept-tos', purpose: 'unlock-bridge' }]
        mockReport = report({ USD: { state: 'action_required', action: 'bridge-tos' } })
        mockReadiness = { ...mockReadiness, rows: { ...ROWS, bank: { kind: 'status', word: 'action_needed' } } }
        mockFollowUps = [terms]
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        expect(screen.queryByTestId('verify-follow-up-bankTerms')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'bank step' }))
        expect(mockStart).toHaveBeenCalledWith('USD')
    })
})

describe('VerifiedPage, bank-ready variant', () => {
    it('names the open accounts that have a row: Your USD, EUR, and ARS accounts are open', () => {
        renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />)
        // the title stays one line whatever the accounts are; the sentence under it names them
        expect(screen.getByText('Accounts available')).toBeTruthy()
        expect(screen.getByText(/Your USD, EUR, and ARS accounts are open\. Add money\./)).toBeTruthy()
    })

    it('records the accounts it shows, and only those with a row (BRL has none here)', () => {
        renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />)
        expect(shownBankReady('u1')).toEqual(['bank.USD', 'bank.EUR', 'local.ARS'])
    })

    it('records nothing while the picker rows load, then records once they have loaded', () => {
        mockReadiness = { isLoading: true, pickerMethods: ['ars', 'bank', 'crypto'], rows: ROWS }
        const view = renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />)
        expect(shownBankReady('u1')).toEqual([])

        mockReadiness = { isLoading: false, pickerMethods: ['ars', 'bank', 'crypto'], rows: ROWS }
        view.rerender(<VerifiedPage variant="bank-ready" returnTo={null} />)
        expect(shownBankReady('u1')).toEqual(['bank.USD', 'bank.EUR', 'local.ARS'])
    })

    it('records nothing while access waits (identity still processing), and nothing once it leaves', () => {
        jest.useFakeTimers()
        mockStatus = 'processing'
        renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />)
        expect(screen.getByText('loading')).toBeTruthy()
        expect(shownBankReady('u1')).toEqual([])
        // the 30 s wait ends without a verification: the page leaves for Home, never shown
        act(() => jest.runOnlyPendingTimers())
        expect(shownBankReady('u1')).toEqual([])
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_SHOWN)).toHaveLength(0)
        jest.useRealTimers()
    })

    it('reports the re-show once, for the visit Home opened', () => {
        markReshowing(['bank.USD'])
        const view = renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />)
        view.rerender(<VerifiedPage variant="bank-ready" returnTo={null} />)
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_RESHOWN)).toEqual([
            [ANALYTICS_EVENTS.VERIFIED_PAGE_RESHOWN, { accounts: ['bank.USD'], variant: 'bank-ready' }],
        ])
    })

    it("a return from a row's flow is the same visit: no second re-show", () => {
        markReshowing(['bank.USD'])
        renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />).unmount()
        // a row was tapped, then Back or the flow's own way back returns with the visit token
        mockVisitToken = rowReturn('bank-ready').token
        renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />)
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_RESHOWN)).toHaveLength(1)
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_SHOWN)).toHaveLength(1)
    })

    it('reports no re-show for a visit Home did not open (the push, a direct link)', () => {
        renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />)
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_SHOWN)).toHaveLength(1)
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_RESHOWN)).toHaveLength(0)
    })

    it('a Home-opened visit left before it showed ends the hand-off: a later direct visit reports nothing', () => {
        markReshowing(['bank.USD'])
        mockStatus = 'processing'
        renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />).unmount()
        mockStatus = 'verified'
        renderWithIntl(<VerifiedPage variant="bank-ready" returnTo={null} />)
        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_RESHOWN)).toHaveLength(0)
    })

    it('tags visit on navigation only (onNavigate, not onLeave) and refreshes user every 3s and on focus while getting ready', async () => {
        jest.useFakeTimers()
        mockFetchUser = jest.fn().mockResolvedValue(null)
        mockReadiness = {
            isLoading: false,
            pickerMethods: ['bank', 'crypto'],
            rows: { ...ROWS, bank: { kind: 'status', word: 'getting_ready' } },
        }
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)
        expect(lastList().onLeave).toBeUndefined()
        expect(typeof lastList().onNavigate).toBe('function')

        await act(async () => {
            jest.advanceTimersByTime(3_000)
            await Promise.resolve()
        })
        expect(mockFetchUser).toHaveBeenCalledTimes(1)

        await act(async () => {
            window.dispatchEvent(new Event('focus'))
            await Promise.resolve()
        })
        expect(mockFetchUser).toHaveBeenCalledTimes(2)
        jest.useRealTimers()
    })

    it('skips a duplicate local poll when useUserAutoRefresh is already polling a pending rail', async () => {
        jest.useFakeTimers()
        mockFetchUser = jest.fn().mockResolvedValue(null)
        mockUserCapabilities = { rails: [{ status: 'pending' }] }
        mockReadiness = {
            isLoading: false,
            pickerMethods: ['ars', 'bank', 'crypto'],
            rows: { ...ROWS, ars: { word: 'getting_ready', beforeIdCheck: false } },
        }
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)

        await act(async () => {
            jest.advanceTimersByTime(9_000)
            await Promise.resolve()
        })
        expect(mockFetchUser).not.toHaveBeenCalled()
        jest.useRealTimers()
    })

    it('resolves a failed ARS row as refused immediately without polling', async () => {
        jest.useFakeTimers()
        mockFetchUser = jest.fn().mockResolvedValue(null)
        mockReadiness = {
            isLoading: false,
            pickerMethods: ['bank', 'crypto'],
            arsRefused: true,
            rows: { ...ROWS, ars: { word: 'not_approved', beforeIdCheck: false } },
        }
        renderWithIntl(<VerifiedPage variant="verified" returnTo={null} />)

        expect(eventsNamed(ANALYTICS_EVENTS.VERIFIED_PAGE_ROWS_RESOLVED)).toEqual([
            [ANALYTICS_EVENTS.VERIFIED_PAGE_ROWS_RESOLVED, expect.objectContaining({ ars: 'refused', bank: 'ready' })],
        ])
        await act(async () => {
            jest.advanceTimersByTime(9_000)
            await Promise.resolve()
        })
        expect(mockFetchUser).not.toHaveBeenCalled()
        jest.useRealTimers()
    })
})
