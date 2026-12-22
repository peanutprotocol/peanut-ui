/**
 * ReceiptActions.handleCancelSendLink is the only consumer of cancelSendLink's
 * 'cancelled' | 'already-claimed' | 'failed' result and the surface that
 * decides what the sender is told about their money (TASK-22091):
 *  - already-claimed → close the receipt, never show "Cancelled"
 *  - failed          → stay open for a retry, label back to idle
 *  - cancelled       → "Cancelled" label, then close
 *
 * The receipt also renders as a page, which passes no loading or close handler.
 * The unclaimed-link reminder opens that page, so the cancel must work there
 * too (TASK-26228).
 */
import React from 'react'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import type { TransactionDetails } from '../transactionTransformer'
import type { ReceiptViewModel } from '../useReceiptViewModel'

const mockCancelSendLink = jest.fn()

jest.mock('next-intl', () => ({ useLocale: () => 'en' }))
jest.mock('@/i18n/app/useAppTranslations', () => ({ useAppTranslations: () => (key: string) => key }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { username: 'sender' } } }) }))
jest.mock('@/hooks/useActivationStatus', () => ({ useActivationStatus: () => ({ isActivated: false }) }))
jest.mock('../useReceiptActions', () => ({
    useReceiptActions: () => ({
        closeRequest: jest.fn(),
        rejectRequest: jest.fn(),
        cancelSendLink: mockCancelSendLink,
    }),
}))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({
        children,
        onClick,
        disabled,
    }: {
        children?: React.ReactNode
        onClick?: () => void
        disabled?: boolean
    }) => (
        <button onClick={onClick} disabled={disabled}>
            {children}
        </button>
    ),
}))
jest.mock('@/components/Global/CancelSendLinkDrawer', () => ({
    __esModule: true,
    default: ({ showCancelLinkDrawer, onClick }: { showCancelLinkDrawer: boolean; onClick: () => void }) =>
        showCancelLinkDrawer ? (
            <button data-testid="confirm-cancel" onClick={onClick}>
                confirm
            </button>
        ) : null,
}))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: ({ children }: { children?: React.ReactNode }) => <button>{children}</button>,
}))
jest.mock('@/components/Global/QRCodeWrapper', () => ({
    __esModule: true,
    default: ({ url }: { url: string }) => <div data-testid="link-qr">{url}</div>,
}))
jest.mock('@/components/Setup/components/PasskeyDocsLink', () => ({ PasskeyDocsLink: () => null }))
jest.mock('../provider-actions/CancelDepositActions', () => ({ CancelDepositActions: () => null }))
jest.mock('../useReceiptReferralAction', () => ({ useReceiptReferralAction: () => null }))
jest.mock('../useRepeatPayment', () => ({ useRepeatPayment: () => null }))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }),
}))
jest.mock('../useReceiptPdfFile', () => ({
    useReceiptPdfFile: () => ({ share: jest.fn(), download: jest.fn(), busy: null, unavailable: false, error: false }),
}))
jest.mock('@/components/0_Bruddle/Toast', () => ({
    useToast: () => ({ success: jest.fn(), error: jest.fn(), info: jest.fn() }),
}))
jest.mock('../ReceiptMoreActionsDrawer', () => ({ ReceiptMoreActionsDrawer: () => null }))
jest.mock('../ReceiptSupportLink', () => ({ ReceiptSupportLink: () => null }))
jest.mock('../DownloadReceiptPdfLink', () => ({ DownloadReceiptPdfLink: () => null }))

import { ReceiptActions } from '../ReceiptActions'

const transaction = {
    id: 'tx-1',
    status: 'pending',
    extraDataForDrawer: {
        originalType: 'TRANSACTION_INTENT',
        originalUserRole: EHistoryUserRole.SENDER,
        kind: 'SEND_LINK',
        link: 'https://peanut.me/claim#p=pw',
    },
} as unknown as TransactionDetails

const vm = {
    isPendingBankRequest: false,
    isPendingRequestee: false,
    isPendingRequester: false,
    isPendingSentLink: true,
} as unknown as ReceiptViewModel

const renderAndCancel = async () => {
    const onClose = jest.fn()
    const setIsLoading = jest.fn()
    render(
        <ReceiptActions
            transaction={transaction}
            vm={vm}
            isPublic={false}
            amountDisplay="$10"
            shouldShowQrShare
            isLoading={false}
            setIsLoading={setIsLoading}
            onClose={onClose}
            setIsModalOpen={jest.fn()}
        />
    )
    fireEvent.click(screen.getByText('actions.cancelLink'))
    fireEvent.click(await screen.findByTestId('confirm-cancel'))
    return { onClose, setIsLoading }
}

beforeEach(() => jest.clearAllMocks())

describe('ReceiptActions — cancel send link outcomes', () => {
    test('already-claimed closes the receipt without ever showing "Cancelled"', async () => {
        mockCancelSendLink.mockResolvedValue('already-claimed')

        const { onClose, setIsLoading } = await renderAndCancel()

        await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
        expect(screen.queryByText('actions.cancelled')).toBeNull()
        expect(screen.getByText('actions.cancelLink')).toBeInTheDocument()
        expect(screen.queryByTestId('confirm-cancel')).toBeNull()
        expect(setIsLoading).toHaveBeenLastCalledWith(false)
    })

    test('failed keeps the confirm drawer open for a retry and the label idle', async () => {
        mockCancelSendLink.mockResolvedValue('failed')

        const { onClose, setIsLoading } = await renderAndCancel()

        await waitFor(() => expect(setIsLoading).toHaveBeenLastCalledWith(false))
        expect(onClose).not.toHaveBeenCalled()
        expect(screen.getByTestId('confirm-cancel')).toBeInTheDocument()
        expect(screen.getByText('actions.cancelLink')).toBeInTheDocument()
    })

    test('cancelled shows the "Cancelled" label', async () => {
        mockCancelSendLink.mockResolvedValue('cancelled')

        await renderAndCancel()

        expect(await screen.findByText('actions.cancelled')).toBeInTheDocument()
    })
})

describe('ReceiptActions on a receipt page, which passes no handlers', () => {
    const renderPage = (props: Partial<React.ComponentProps<typeof ReceiptActions>> = {}) =>
        render(
            <ReceiptActions
                transaction={transaction}
                vm={vm}
                isPublic={false}
                amountDisplay="$10"
                shouldShowQrShare
                {...props}
            />
        )
    const isBefore = (first: HTMLElement, second: HTMLElement) =>
        Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

    test.each([false, true])('the sender can cancel the link (isPublic=%s)', async (isPublic) => {
        mockCancelSendLink.mockResolvedValue('cancelled')
        renderPage({ isPublic })

        fireEvent.click(screen.getByText('actions.cancelLink'))
        fireEvent.click(await screen.findByTestId('confirm-cancel'))

        expect(await screen.findByText('actions.cancelled')).toBeInTheDocument()
        expect(mockCancelSendLink).toHaveBeenCalledTimes(1)
        // the refetch may still say pending: the page must not offer the dead link
        expect(screen.queryByText('actions.shareLink')).toBeNull()
        expect(screen.queryByTestId('link-qr')).toBeNull()
    })

    test.each([
        ['the claim page, which stays open, drops the dead link', undefined, 0],
        ['the details drawer, which closes itself, keeps its layout', jest.fn(), 1],
    ])('after a cancel, %s', async (_name, setIsModalOpen, shareButtons) => {
        mockCancelSendLink.mockResolvedValue('cancelled')
        renderPage({ onClose: jest.fn(), setIsModalOpen })

        fireEvent.click(screen.getByText('actions.cancelLink'))
        fireEvent.click(await screen.findByTestId('confirm-cancel'))

        expect(await screen.findByText('actions.cancelled')).toBeInTheDocument()
        expect(screen.queryAllByText('actions.shareLink')).toHaveLength(shareButtons)
        expect(screen.queryAllByTestId('link-qr')).toHaveLength(shareButtons)
    })

    test('a link the recipient claimed first is retired, and never called cancelled', async () => {
        mockCancelSendLink.mockResolvedValue('already-claimed')
        renderPage()

        fireEvent.click(screen.getByText('actions.cancelLink'))
        fireEvent.click(await screen.findByTestId('confirm-cancel'))

        // the entry still says pending here, as it does while the refetch is late
        await waitFor(() => expect(screen.queryByText('actions.shareLink')).toBeNull())
        expect(screen.queryByTestId('link-qr')).toBeNull()
        expect(screen.queryByText('actions.cancelLink')).toBeNull()
        expect(screen.queryByText('actions.cancelled')).toBeNull()
    })

    test('the confirm closes once the link is no longer pending', async () => {
        const page = (shouldShowQrShare: boolean) => (
            <ReceiptActions
                transaction={transaction}
                vm={vm}
                isPublic={false}
                amountDisplay="$10"
                shouldShowQrShare={shouldShowQrShare}
            />
        )
        const { rerender } = render(page(true))
        fireEvent.click(screen.getByText('actions.cancelLink'))
        expect(await screen.findByTestId('confirm-cancel')).toBeInTheDocument()

        rerender(page(false))
        expect(screen.queryByTestId('confirm-cancel')).toBeNull()
    })

    test('the button is busy while the cancel runs, and a failure can be retried', async () => {
        let finish!: (result: string) => void
        mockCancelSendLink.mockReturnValue(new Promise((resolve) => (finish = resolve)))
        renderPage()

        fireEvent.click(screen.getByText('actions.cancelLink'))
        fireEvent.click(await screen.findByTestId('confirm-cancel'))
        expect(screen.getByText('actions.cancelling').closest('button')).toBeDisabled()

        await act(async () => finish('failed'))
        expect(screen.getByText('actions.cancelLink').closest('button')).toBeEnabled()
        expect(screen.getByTestId('confirm-cancel')).toBeInTheDocument()
    })

    test('a sent link shows its QR, then Share, then Cancel', () => {
        renderPage()

        expect(isBefore(screen.getByTestId('link-qr'), screen.getByText('actions.shareLink'))).toBe(true)
        expect(isBefore(screen.getByText('actions.shareLink'), screen.getByText('actions.cancelLink'))).toBe(true)
    })

    test('a request keeps its QR above Share, and has no Cancel link', () => {
        const request = {
            ...transaction,
            extraDataForDrawer: {
                ...transaction.extraDataForDrawer,
                kind: 'P2P_REQUEST_FULFILL',
                originalUserRole: EHistoryUserRole.RECIPIENT,
            },
        } as unknown as TransactionDetails
        renderPage({ transaction: request, vm: { ...vm, isPendingSentLink: false } })

        expect(isBefore(screen.getByTestId('link-qr'), screen.getByText('actions.shareLink'))).toBe(true)
        expect(screen.queryByText('actions.cancelLink')).toBeNull()
    })

    test('names the other device only once this one was asked for the link', () => {
        const { rerender } = renderPage({ shouldShowQrShare: false, isLinkLookupPending: true })
        expect(screen.queryByText('pendingLinkDeviceNote')).toBeNull()

        rerender(
            <ReceiptActions
                transaction={transaction}
                vm={vm}
                isPublic={false}
                amountDisplay="$10"
                shouldShowQrShare={false}
            />
        )
        expect(screen.getByText('pendingLinkDeviceNote')).toBeInTheDocument()
    })
})
