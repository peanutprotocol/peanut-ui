/**
 * RhinoDepositView — sub-minimum gate (TASK-21669). Rhino accepts a deposit
 * below the chain's SDA floor on-chain but never bridges it (funds strand
 * uncredited), so a fixed-amount request payment below the floor must never
 * see the deposit address. The floor is per-chain and only known from the SDA
 * response, which is why the gate lives here and not in the action list.
 */
import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { IntlWrapper } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import type { CreateDepositAddressResponse } from '@/services/services.types'

jest.mock('@/services/rhino', () => ({
    rhinoApi: {
        getDepositAddressStatus: jest.fn().mockResolvedValue({ status: 'pending' }),
        resetDepositAddressStatus: jest.fn(),
    },
}))

jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title }: { title?: string }) => <div data-testid="nav-header">{title}</div>,
}))

jest.mock('@/components/Global/QRCodeWrapper', () => ({
    __esModule: true,
    default: ({ url }: { url: string }) => <div data-testid="deposit-qr">{url}</div>,
}))

jest.mock('@/components/User/UserCard', () => ({
    __esModule: true,
    default: ({ person }: { person?: unknown }) => <div data-testid="user-card" data-person={person ? 'yes' : 'no'} />,
}))

import { personFrom } from '@/lib/person/person'
import RhinoDepositView from '../RhinoDeposit.view'
import { rhinoApi } from '@/services/rhino'

const DEPOSIT_ADDRESS = '0x1234567890abcdef1234567890abcdef12345678'

const depositAddressData = {
    depositAddress: DEPOSIT_ADDRESS,
    minDepositLimitUsd: 5,
    maxDepositLimitUsd: 5000,
} as CreateDepositAddressResponse

const renderView = (amount?: number, extra: Partial<React.ComponentProps<typeof RhinoDepositView>> = {}) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return render(
        <IntlWrapper>
            <QueryClientProvider client={queryClient}>
                <RhinoDepositView
                    headerTitle="Pay"
                    chainType="EVM"
                    setChainType={jest.fn()}
                    depositAddressData={depositAddressData}
                    isDepositAddressDataLoading={false}
                    onSuccess={jest.fn()}
                    amount={amount}
                    {...extra}
                />
            </QueryClientProvider>
        </IntlWrapper>
    )
}

beforeEach(() => jest.clearAllMocks())

// CopyToClipboard toasts on a failed copy; the view renders it, so it needs the hook.
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ error: jest.fn() }) }))

describe('RhinoDepositView sub-minimum gate', () => {
    it('blocks a fixed amount below the chain floor — no deposit address, minimum message shown', () => {
        renderView(3)

        expect(screen.getByText(en.payment.minAmount.title)).toBeInTheDocument()
        expect(screen.queryByTestId('deposit-qr')).not.toBeInTheDocument()
        expect(screen.queryByText(/0x1234/)).not.toBeInTheDocument()
    })

    it('shows the deposit address at or above the chain floor', () => {
        renderView(5)

        expect(screen.getByTestId('deposit-qr')).toHaveTextContent(DEPOSIT_ADDRESS)
        expect(screen.queryByText(en.payment.minAmount.title)).not.toBeInTheDocument()
    })

    it('never nests the copy glyph as a button inside the address button', () => {
        renderView(5)

        // the address row Button drives copy(); the inner glyph must be
        // presentational — <button><button> is invalid DOM and browsers
        // repair it into two overlapping controls
        const nested = document.querySelectorAll('button button')
        expect(nested).toHaveLength(0)
    })

    it('leaves open-amount deposit flows (no amount prop) ungated', () => {
        renderView(undefined)

        expect(screen.getByTestId('deposit-qr')).toHaveTextContent(DEPOSIT_ADDRESS)
        expect(screen.queryByText(en.payment.minAmount.title)).not.toBeInTheDocument()
    })
})

// TASK-23856: an external-wallet deposit that arrived short of its charge keeps
// the payer on this card. It states what arrived and what is still needed in
// place of the user card, keeps the address for the rest, and clears the
// address status so the poll sees the next transfer.
describe('RhinoDepositView after a short deposit', () => {
    const shortDeposit = { received: '33', asked: '58.51' }

    it('states what arrived and what is still needed, keeps the address, and exits on Done', () => {
        const onDone = jest.fn()
        renderView(58.51, { showUserCard: true, shortDeposit, onDone })

        expect(screen.getByText('$33 of $58.51 received')).toBeInTheDocument()
        expect(screen.getByText('$25.51 is still needed. Send it to the address below.')).toBeInTheDocument()
        expect(screen.queryByTestId('user-card')).not.toBeInTheDocument()
        expect(screen.getByTestId('deposit-qr')).toHaveTextContent(DEPOSIT_ADDRESS)

        fireEvent.click(screen.getByRole('button', { name: 'Done' }))
        expect(onDone).toHaveBeenCalledTimes(1)
    })

    it('clears the address status, with the charge id, so the poll sees the next transfer', async () => {
        renderView(58.51, { shortDeposit, chargeId: 'charge-1' })
        await waitFor(() =>
            expect(rhinoApi.resetDepositAddressStatus).toHaveBeenCalledWith(DEPOSIT_ADDRESS, 'charge-1')
        )
    })

    // Rhino can report a top-up before the API books it; the read-back then
    // ends with the card still short, and the next transfer must be seen too.
    it('clears the status again after each read-back that leaves the card short', async () => {
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        const view = (isConfirming: boolean) => (
            <IntlWrapper>
                <QueryClientProvider client={queryClient}>
                    <RhinoDepositView
                        headerTitle="Pay"
                        chainType="EVM"
                        setChainType={jest.fn()}
                        depositAddressData={depositAddressData}
                        isDepositAddressDataLoading={false}
                        onSuccess={jest.fn()}
                        amount={58.51}
                        shortDeposit={shortDeposit}
                        isConfirming={isConfirming}
                    />
                </QueryClientProvider>
            </IntlWrapper>
        )
        const { rerender } = render(view(false))
        await waitFor(() => expect(rhinoApi.resetDepositAddressStatus).toHaveBeenCalledTimes(1))

        rerender(view(true))
        rerender(view(false))
        await waitFor(() => expect(rhinoApi.resetDepositAddressStatus).toHaveBeenCalledTimes(2))
    })

    it('leaves the status alone, and shows no Done, on an ordinary deposit', () => {
        renderView(58.51, { showUserCard: true, identifier: 'alice', person: personFrom({ username: 'alice' }) })
        expect(rhinoApi.resetDepositAddressStatus).not.toHaveBeenCalled()
        expect(screen.getByTestId('user-card')).toHaveAttribute('data-person', 'yes')
        expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument()
    })

    // the amount on the card is the payment: it never waits on a profile fetch
    it('keeps the amount card for a handle with no person known', () => {
        renderView(58.51, { showUserCard: true, identifier: 'alice' })
        expect(screen.getByTestId('user-card')).toHaveAttribute('data-person', 'no')
    })
})

// TASK-25234: TRX or SOL sent to a stablecoin-only address never arrives, and Rhino sends no webhook.
describe('RhinoDepositView native coin warning', () => {
    it.each([
        ['TRON', 'TRX'],
        ['SOL', 'SOL'],
    ] as const)('names the network coin that does not arrive on %s', (chainType, coin) => {
        renderView(5, { chainType })

        expect(screen.getByTestId('native-coin-warning')).toHaveTextContent(
            en.addMoney.crypto.nativeCoin.replace('{coin}', coin)
        )
    })

    it('shows no coin warning on EVM, which takes ETH', () => {
        renderView(5)

        expect(screen.queryByTestId('native-coin-warning')).not.toBeInTheDocument()
    })
})

// A deposit under the minimum is never credited: the screen says so beside the minimum (TASK-25139).
describe('RhinoDepositView under-minimum warning', () => {
    const warning = () => screen.queryByText(en.addMoney.crypto.belowMinimumLoss)

    it('warns where the minimum is shown', () => {
        renderView(undefined)
        expect(warning()).toBeInTheDocument()
    })

    it.each([
        ['the limits are hidden', { hideDepositLimits: true }],
        ['there is no minimum', { depositAddressData: { ...depositAddressData, minDepositLimitUsd: 0 } }],
    ])('says nothing where %s', (_, extra) => {
        renderView(undefined, extra)
        expect(warning()).not.toBeInTheDocument()
    })
})
