/**
 * CancelDepositActions — cancel buttons for pending bank-deposit flows.
 *
 * Regression tests for the instant-cancel bug: the cancel button fired
 * cancelOnramp straight from onClick with no confirmation, sitting right next
 * to the support link — a real user cancelled a funded deposit while trying to
 * report a problem, making the wire unmatchable. Every cancel must go through
 * an explicit confirmation first. Nested primitives are stubbed so only this
 * component's own logic is under test.
 */
import React from 'react'
import { render as rtlRender, screen, fireEvent, waitFor, type RenderOptions } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'

const render = (ui: React.ReactElement, options?: RenderOptions) => rtlRender(ui, { wrapper: IntlWrapper, ...options })

const mockCancelOnramp = jest.fn()
jest.mock('@/app/actions/onramp', () => ({
    cancelOnramp: (...args: unknown[]) => mockCancelOnramp(...args),
}))
const mockMantecaCancel = jest.fn()
jest.mock('@/services/manteca', () => ({
    mantecaApi: { cancelDeposit: (...args: unknown[]) => mockMantecaCancel(...args) },
}))
const mockChargesCancel = jest.fn()
jest.mock('@/services/charges', () => ({
    chargesApi: { cancel: (...args: unknown[]) => mockChargesCancel(...args) },
}))
const mockInvalidateQueries = jest.fn()
jest.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/components/TransactionDetails/transaction-predicates', () => ({
    isMantecaOnrampEntry: (transaction: { extraDataForDrawer?: { provider?: string } }) =>
        transaction.extraDataForDrawer?.provider === 'MANTECA',
    isRequestEntry: () => false,
}))
jest.mock('@/hooks/useTransactionHistory', () => ({
    EHistoryUserRole: { SENDER: 'SENDER' },
}))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({
        children,
        onClick,
        disabled,
    }: {
        children: React.ReactNode
        onClick?: () => void
        disabled?: boolean
    }) => (
        <button onClick={onClick} disabled={disabled}>
            {children}
        </button>
    ),
}))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => <span /> }))
jest.mock('@/components/0_Bruddle/IconBubble', () => ({ IconBubble: () => <span /> }))
jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({
        open,
        onOpenChange,
        children,
    }: {
        open?: boolean
        onOpenChange?: (open: boolean) => void
        children?: React.ReactNode
    }) =>
        open ? (
            <div data-testid="confirm-drawer">
                {children}
                <button onClick={() => onOpenChange?.(false)}>Dismiss</button>
            </div>
        ) : null,
    DrawerContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    DrawerHeader: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    DrawerTitle: ({ children }: { children?: React.ReactNode }) => <p>{children}</p>,
    DrawerDescription: ({ children }: { children?: React.ReactNode }) => <p>{children}</p>,
}))

// import must come after jest.mock
import { CancelDepositActions } from '../CancelDepositActions'

// these components call useTranslations; IntlWrapper supplies the en catalog
// so the English assertions below keep asserting the real shipped copy
const pendingBridgeOnramp = {
    id: 'tx-1',
    direction: 'bank_deposit',
    status: 'pending',
    extraDataForDrawer: { depositInstructions: { deposit_message: 'BRGTESTREF1234567890' } },
} as unknown as import('@/components/TransactionDetails/transactionTransformer').TransactionDetails

type Transaction = import('@/components/TransactionDetails/transactionTransformer').TransactionDetails

// stands in for the receipt: owns the confirm state and opens it the way the
// More actions row does
function Harness({
    transaction = pendingBridgeOnramp,
    setIsModalOpen,
}: {
    transaction?: Transaction
    setIsModalOpen?: (isModalOpen: boolean) => void
}) {
    const [confirmOpen, setConfirmOpen] = React.useState(false)
    return (
        <>
            <button onClick={() => setConfirmOpen(true)}>Open cancel</button>
            <CancelDepositActions
                transaction={transaction}
                isPendingBankRequest={false}
                setIsLoading={jest.fn()}
                onClose={jest.fn()}
                setIsModalOpen={setIsModalOpen}
                confirmOpen={confirmOpen}
                onConfirmOpenChange={setConfirmOpen}
            />
        </>
    )
}

const renderCancel = (setIsModalOpen?: (isModalOpen: boolean) => void) =>
    render(<Harness setIsModalOpen={setIsModalOpen} />)

beforeEach(() => {
    mockCancelOnramp.mockReset().mockResolvedValue({})
    mockMantecaCancel.mockReset()
    mockInvalidateQueries.mockReset().mockResolvedValue(undefined)
})

describe('CancelDepositActions confirmation gate', () => {
    it('opening the cancel does NOT cancel — it asks for confirmation instead', () => {
        renderCancel()

        expect(screen.queryByTestId('confirm-drawer')).not.toBeInTheDocument()
        fireEvent.click(screen.getByText('Open cancel'))

        expect(mockCancelOnramp).not.toHaveBeenCalled()
        expect(screen.getByTestId('confirm-drawer')).toBeInTheDocument()
        expect(screen.getByText('Cancel this deposit?')).toBeInTheDocument()
    })

    it('cancels only after the user confirms', async () => {
        renderCancel()

        fireEvent.click(screen.getByText('Open cancel'))
        fireEvent.click(screen.getByText('Yes, cancel deposit'))

        await waitFor(() => expect(mockCancelOnramp).toHaveBeenCalledWith('tx-1'))
    })

    it('double-tapping the confirm button fires the cancel exactly once', async () => {
        // keep the cancel in-flight so the second tap lands while the first runs
        let resolveCancel: (v: unknown) => void
        mockCancelOnramp.mockReturnValue(new Promise((resolve) => (resolveCancel = resolve)))
        renderCancel()

        fireEvent.click(screen.getByText('Open cancel'))
        const confirmButton = screen.getByText('Yes, cancel deposit')
        fireEvent.click(confirmButton)
        fireEvent.click(confirmButton)

        resolveCancel!({})
        await waitFor(() => expect(mockCancelOnramp).toHaveBeenCalledTimes(1))
    })

    it('dismissing the confirmation leaves the deposit untouched', () => {
        renderCancel()

        fireEvent.click(screen.getByText('Open cancel'))
        fireEvent.click(screen.getByText('Dismiss'))

        expect(mockCancelOnramp).not.toHaveBeenCalled()
        expect(screen.queryByTestId('confirm-drawer')).not.toBeInTheDocument()
    })

    it('releases the parent lock when a status update makes the tx non-cancellable', async () => {
        const setIsModalOpen = jest.fn()
        const { rerender } = render(<Harness setIsModalOpen={setIsModalOpen} />)

        fireEvent.click(screen.getByText('Open cancel'))
        expect(setIsModalOpen).toHaveBeenLastCalledWith(true)

        // the websocket-driven history refresh completes the deposit while the
        // confirm is open — the cancel branch disappears, and the parent
        // drawer must be released or it rejects every close forever
        const completed = {
            ...pendingBridgeOnramp,
            status: 'completed',
        } as unknown as import('@/components/TransactionDetails/transactionTransformer').TransactionDetails
        rerender(<Harness transaction={completed} setIsModalOpen={setIsModalOpen} />)
        await waitFor(() => expect(setIsModalOpen).toHaveBeenLastCalledWith(false))
        expect(screen.queryByTestId('confirm-drawer')).not.toBeInTheDocument()
    })

    /*
     * The nesting contract with TransactionDetailsDrawer: the parent refuses
     * to close only while isModalOpen is true, so the confirm drawer's open
     * state MUST be mirrored into setIsModalOpen — if the mirror stops firing,
     * the details drawer closes underneath, this component unmounts, and the
     * confirmation the user is looking at vanishes before the cancel can run.
     */
    it('mirrors the confirm drawer into setIsModalOpen: open, confirm, dismiss', async () => {
        const setIsModalOpen = jest.fn()
        renderCancel(setIsModalOpen)

        // arming the cancel opens the confirm drawer -> parent must be locked
        fireEvent.click(screen.getByText('Open cancel'))
        expect(setIsModalOpen).toHaveBeenLastCalledWith(true)

        // confirming closes the drawer -> parent must be released
        fireEvent.click(screen.getByText('Yes, cancel deposit'))
        await waitFor(() => expect(setIsModalOpen).toHaveBeenLastCalledWith(false))

        // dismissing (instead of confirming) must release it too
        setIsModalOpen.mockClear()
        fireEvent.click(screen.getByText('Open cancel'))
        expect(setIsModalOpen).toHaveBeenLastCalledWith(true)
        fireEvent.click(screen.getByText('Dismiss'))
        await waitFor(() => expect(setIsModalOpen).toHaveBeenLastCalledWith(false))
    })
})

describe('CancelDepositActions confirm text', () => {
    const pendingMantecaOnramp = (code: string) =>
        ({
            id: 'tx-2',
            direction: 'bank_deposit',
            status: 'pending',
            currency: { amount: '10000', code },
            extraDataForDrawer: { provider: 'MANTECA' },
        }) as unknown as Transaction

    const confirmText = (transaction: Transaction) => {
        render(<Harness transaction={transaction} />)
        fireEvent.click(screen.getByText('Open cancel'))
        return screen.getByTestId('confirm-drawer').textContent
    }

    // our cancel never reaches Manteca: pesos that land later stay there and
    // the API converts them for the Peanut balance (TASK-25550, api#2058)
    it('a Manteca peso deposit says late pesos become dollars, not that the bank gets them back', () => {
        const text = confirmText(pendingMantecaOnramp('ARS'))

        expect(text).toContain(
            'If your pesos arrive after you cancel, we convert them to dollars and add them to your Peanut balance, usually within a few hours.'
        )
        expect(text).not.toContain('returned to your bank')
    })

    it('a Bridge deposit keeps the return-to-bank text', () => {
        const text = confirmText(pendingBridgeOnramp)

        expect(text).toContain('the money will be returned to your bank instead.')
        expect(text).not.toContain('pesos')
    })

    it('a Manteca BRL deposit keeps the return-to-bank text', () => {
        expect(confirmText(pendingMantecaOnramp('BRL'))).toContain('the money will be returned to your bank instead.')
    })

    it('confirming a Manteca peso deposit cancels it through Manteca', async () => {
        mockMantecaCancel.mockResolvedValue({})
        confirmText(pendingMantecaOnramp('ARS'))

        fireEvent.click(screen.getByText('Yes, cancel deposit'))

        await waitFor(() => expect(mockMantecaCancel).toHaveBeenCalledWith('tx-2'))
        expect(mockCancelOnramp).not.toHaveBeenCalled()
    })
})

describe('CancelDepositActions bank-paid request', () => {
    const pendingBankRequest = {
        id: 'charge-1',
        status: 'pending',
        extraDataForDrawer: { originalUserRole: 'SENDER', bridgeTransferId: 'bt-1' },
    } as unknown as import('@/components/TransactionDetails/transactionTransformer').TransactionDetails

    const renderControlled = (confirmOpen: boolean, onConfirmOpenChange = jest.fn()) =>
        render(
            <CancelDepositActions
                transaction={pendingBankRequest}
                isPendingBankRequest
                setIsLoading={jest.fn()}
                onClose={jest.fn()}
                confirmOpen={confirmOpen}
                onConfirmOpenChange={onConfirmOpenChange}
            />
        )

    it('renders no button of its own; the drawer follows the controlled flag', () => {
        const { rerender } = renderControlled(false)
        expect(screen.queryByRole('button')).not.toBeInTheDocument()
        expect(screen.queryByTestId('confirm-drawer')).not.toBeInTheDocument()

        rerender(
            <CancelDepositActions
                transaction={pendingBankRequest}
                isPendingBankRequest
                setIsLoading={jest.fn()}
                onClose={jest.fn()}
                confirmOpen
                onConfirmOpenChange={jest.fn()}
            />
        )
        expect(screen.getByText('Cancel this request?')).toBeInTheDocument()
    })

    it('confirming cancels the bridge onramp, then the charge, and closes through the callback', async () => {
        mockChargesCancel.mockReset().mockResolvedValue(undefined)
        const onConfirmOpenChange = jest.fn()
        renderControlled(true, onConfirmOpenChange)

        fireEvent.click(screen.getByText('Yes, cancel request'))

        expect(onConfirmOpenChange).toHaveBeenCalledWith(false)
        await waitFor(() => expect(mockChargesCancel).toHaveBeenCalledWith('charge-1'))
        expect(mockCancelOnramp).toHaveBeenCalledWith('bt-1')
    })
})
