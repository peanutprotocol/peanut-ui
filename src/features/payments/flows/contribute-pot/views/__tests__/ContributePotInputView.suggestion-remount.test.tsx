/**
 * TASK-23856: the amount screen remounts when the payer comes back from the
 * deposit address. A field that only ever held the suggestion follows the new
 * remainder; an amount the payer typed survives.
 */
import React, { type ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { IntlWrapper } from '@/test-utils/intl'
import { NuqsTestingAdapter, withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import type { TRequestResponse } from '@/services/services.types'

const mockGet = jest.fn()
const mockPayAmounts = jest.fn()
jest.mock('@/services/requests', () => ({
    requestsApi: {
        get: (...args: unknown[]) => mockGet(...args),
        payAmounts: (...args: unknown[]) => mockPayAmounts(...args),
    },
}))
jest.mock('@/features/payments/shared/hooks/useChargeManager', () => ({
    useChargeManager: () => ({ createCharge: jest.fn(), fetchCharge: jest.fn() }),
}))
jest.mock('@/features/payments/shared/hooks/usePaymentRecorder', () => ({
    usePaymentRecorder: () => ({ recordPayment: jest.fn() }),
}))
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ address: undefined, sendMoney: jest.fn(), hasSufficientSpendableBalance: () => true }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null, isFetchingUser: false }) }))
jest.mock('@/hooks/useFriendlyError', () => ({ useFriendlyError: () => String }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/User/UserCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/SupportCTA', () => ({ __esModule: true, default: () => null }))
jest.mock('../../components/RequestPotActionList', () => ({ RequestPotActionList: () => null }))
const mockUseAddMoneyAction = jest.fn((_args: { urlState: Record<string, string | undefined> }) => ({
    gapUsd: undefined,
    openAddMoney: jest.fn(),
    drawer: null,
}))
jest.mock('@/features/add-money/drawer/useAddMoneyAction', () => ({
    useAddMoneyAction: (args: { urlState: Record<string, string | undefined> }) => mockUseAddMoneyAction(args),
}))

import { ContributePotFlowProvider, useContributePotFlowContext } from '../../ContributePotFlowContext'
import { ContributePotInputView } from '../ContributePotInputView'

const request = {
    uuid: 'request-1',
    status: 'OPEN',
    tokenAmount: '99.16',
    recipientAddress: '0x1111111111111111111111111111111111111111',
    recipientAccount: { userId: 'ana', identifier: '0x1', type: 'peanut-wallet', user: { username: 'ana' } },
    charges: [],
    totalCollectedAmount: 0,
} as unknown as TRequestResponse

const left = (amount: string) => ({
    requestCurrency: 'USD',
    requestAmount: '99.16',
    remainingAmount: amount,
    rails: [{ kind: 'peanut_balance', payerAmount: { amount, currency: 'USD' } }],
})

// the amount screen, or nothing while the payer is on the deposit address
function Screens() {
    const { currentView, setCurrentView } = useContributePotFlowContext()
    return (
        <>
            <button onClick={() => setCurrentView('EXTERNAL_WALLET')}>leave</button>
            <button onClick={() => setCurrentView('INITIAL')}>return</button>
            {currentView === 'INITIAL' && <ContributePotInputView />}
        </>
    )
}

const renderFlow = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const Nuqs = withNuqsTestingAdapter({ hasMemory: true })
    const wrapper = ({ children }: { children: ReactNode }) => (
        <IntlWrapper>
            <Nuqs>
                <QueryClientProvider client={client}>
                    <ContributePotFlowProvider initialRequest={request}>{children}</ContributePotFlowProvider>
                </QueryClientProvider>
            </Nuqs>
        </IntlWrapper>
    )
    return render(<Screens />, { wrapper })
}

const field = () => screen.getByRole('textbox') as HTMLInputElement

// the remainder drops while the payer is away: someone paid by bank
const leaveWhileRemainderDrops = async () => {
    mockGet.mockResolvedValue(request)
    mockPayAmounts.mockResolvedValue(left('58.51'))
    fireEvent.click(screen.getByText('leave'))
    expect(screen.queryByRole('textbox')).toBeNull()
    await act(async () => {
        fireEvent.click(screen.getByText('return'))
    })
}

beforeEach(() => {
    jest.clearAllMocks()
    mockPayAmounts.mockResolvedValue(left('99.16'))
})

test('a field that only held the suggestion takes the new remainder', async () => {
    renderFlow()
    await waitFor(() => expect(field().value).toBe('99.16'))

    await leaveWhileRemainderDrops()

    await waitFor(() => expect(field().value).toBe('58.51'))
})

test('a typed amount survives the round trip', async () => {
    renderFlow()
    await waitFor(() => expect(field().value).toBe('99.16'))
    fireEvent.change(field(), { target: { value: '33.05' } })

    await leaveWhileRemainderDrops()

    await waitFor(() => expect(mockPayAmounts).toHaveBeenCalledTimes(2))
    expect(field().value).toBe('33.05')
})

// TASK-25467: Add money leaves the page (a bank page, /verify) and comes back to the pot URL that
// useAddMoneyAction builds from `urlState`, so the whole provider mounts again from that URL.
describe('back from Add money', () => {
    let lastQuery = ''
    const mountFromUrl = (searchParams: string) => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const Nuqs = withNuqsTestingAdapter({
            searchParams,
            hasMemory: true,
            onUrlUpdate: (update) => (lastQuery = update.queryString),
        })
        return render(
            <IntlWrapper>
                <Nuqs>
                    <QueryClientProvider client={client}>
                        <ContributePotFlowProvider initialRequest={request}>
                            <ContributePotInputView />
                        </ContributePotFlowProvider>
                    </QueryClientProvider>
                </Nuqs>
            </IntlWrapper>
        )
    }

    test('the view hands Add money the suggestion with the amount', async () => {
        mountFromUrl('')
        await waitFor(() => expect(field().value).toBe('99.16'))
        await waitFor(() =>
            expect(mockUseAddMoneyAction.mock.calls.at(-1)?.[0].urlState).toEqual({
                amount: '99.16',
                suggested: '99.16',
            })
        )
    })

    test('an amount that was only the suggestion takes the new remainder', async () => {
        mockPayAmounts.mockResolvedValue(left('58.51'))
        mountFromUrl('?amount=99.16&suggested=99.16')
        await waitFor(() => expect(field().value).toBe('58.51'))
        // read once, it leaves the URL: a refresh must not take a later amount for the old suggestion
        await waitFor(() => expect(lastQuery).toBe('?amount=58.51'))
    })

    test('a typed amount survives', async () => {
        mockPayAmounts.mockResolvedValue(left('58.51'))
        mountFromUrl('?amount=33.05&suggested=99.16')
        await waitFor(() => expect(mockPayAmounts).toHaveBeenCalled())
        // let the refreshed remainder render before checking it left the typed amount alone
        await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
        expect(field().value).toBe('33.05')
    })

    // Release 171 QA: tapping a bank in the drawer crashed with React error 185. While the router leaves, this
    // page still renders and sees the bank page's URL. Any write from it then fed a loop: it must write nothing.
    // The user's way: no amount typed, the field shows the suggestion, then the URL becomes the bank page's.
    test('leaving for a bank page with the suggestion shown, the pot writes nothing to the URL', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const writes: string[] = []
        const at = (searchParams: string) => (
            <IntlWrapper>
                <NuqsTestingAdapter
                    searchParams={searchParams}
                    hasMemory
                    onUrlUpdate={(u) => writes.push(u.queryString)}
                >
                    <QueryClientProvider client={client}>
                        <ContributePotFlowProvider initialRequest={request}>
                            <ContributePotInputView />
                        </ContributePotFlowProvider>
                    </QueryClientProvider>
                </NuqsTestingAdapter>
            </IntlWrapper>
        )
        const { rerender } = render(at('?id=request-1'))
        await waitFor(() => expect(field().value).toBe('99.16'))
        await act(() => new Promise((resolve) => setTimeout(resolve, 100)))
        writes.length = 0

        await act(async () => {
            rerender(at('?amount=26.80&returnTo=%2Fpay-request%3Fid%3Drequest-1%26amount%3D99.16%26suggested%3D99.16'))
        })
        await act(() => new Promise((resolve) => setTimeout(resolve, 300)))

        expect(field().value).toBe('99.16')
        expect(writes).toEqual([])
    })
})
