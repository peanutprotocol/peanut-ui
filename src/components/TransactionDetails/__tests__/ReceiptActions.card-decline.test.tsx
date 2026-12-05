jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import type { TransactionDetails } from '../transactionTransformer'
import type { ReceiptViewModel } from '../useReceiptViewModel'
import type { ReceiptMoreAction } from '../ReceiptMoreActionsDrawer'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
import posthog from 'posthog-js'
const mockCapture = posthog.capture as jest.Mock

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/utils/capacitor', () => ({
    isCapacitor: jest.fn().mockReturnValue(false),
    isIOSNative: jest.fn().mockReturnValue(false),
    isAndroidNative: jest.fn().mockReturnValue(false),
    isLegacyWebKit: jest.fn().mockReturnValue(false),
    openExternalUrl: jest.fn(),
}))
jest.mock('../useReceiptActions', () => ({
    useReceiptActions: () => ({ closeRequest: jest.fn(), rejectRequest: jest.fn(), cancelSendLink: jest.fn() }),
}))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({
        children,
        onClick,
        disabled,
        ...rest
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & { children?: React.ReactNode }) => (
        <button onClick={onClick} disabled={disabled} data-testid={(rest as Record<string, string>)['data-testid']}>
            {children}
        </button>
    ),
}))
jest.mock('@/components/0_Bruddle/Callout', () => ({
    Callout: ({ children, ...rest }: { children?: React.ReactNode; 'data-testid'?: string }) => (
        <div data-testid={rest['data-testid']}>{children}</div>
    ),
}))
jest.mock('@/components/Global/CancelSendLinkDrawer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: ({ children }: { children?: React.ReactNode }) => <button data-testid="link-share">{children}</button>,
}))
jest.mock('../useReceiptPdfFile', () => ({
    useReceiptPdfFile: jest.fn(() => ({
        share: jest.fn(),
        download: jest.fn(),
        busy: null,
        unavailable: false,
        error: false,
    })),
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-1' }, accounts: [] } }),
}))
jest.mock('@/features/pix/usePixKeySend', () => ({ usePixKeySend: () => ({ via: 'pay', block: null }) }))
jest.mock('../useReceiptReferralAction', () => ({ useReceiptReferralAction: () => null }))
jest.mock('@/components/Setup/components/PasskeyDocsLink', () => ({ PasskeyDocsLink: () => null }))
jest.mock('../provider-actions/CancelDepositActions', () => ({ CancelDepositActions: () => null }))
jest.mock('../ReceiptSupportLink', () => ({ ReceiptSupportLink: () => <div data-testid="support-link" /> }))
jest.mock('../DownloadReceiptPdfLink', () => ({ DownloadReceiptPdfLink: () => <div data-testid="public-download" /> }))
jest.mock('../ReceiptMoreActionsDrawer', () => ({
    ReceiptMoreActionsDrawer: ({ open, actions }: { open: boolean; actions: ReceiptMoreAction[] }) => (
        <div data-testid="more-actions-drawer" data-open={open}>
            {actions.map((action) => (
                <button key={action.title + action.icon} data-testid={action['data-testid']} onClick={action.onSelect}>
                    {action.title}
                </button>
            ))}
        </div>
    ),
}))
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({
        isLoading: true,
        residenceIso2s: ['AR'],
        ready: { account: [], transfer: [], pix: [], ars: [] },
        topUpGates: {},
        pickerMethods: ['crypto'],
    }),
}))

let mockWallet = {
    availableSpendableBalance: 10_000_000n as bigint | undefined,
    isSpendableBalanceReady: true,
    isSpendableBalanceSettled: true,
}
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => mockWallet,
}))

let capturedDrawerProps: {
    open: boolean
    nested?: boolean
    place: string
    targetUsd: number
    gapUsd: number | undefined
    onDismiss: () => void
    onBankSent: (inDollars: boolean) => void
} | null = null
jest.mock('@/features/add-money/drawer/AddMoneyDrawer', () => ({
    AddMoneyDrawer: (props: NonNullable<typeof capturedDrawerProps>) => {
        capturedDrawerProps = props
        return (
            <div
                data-testid="mock-add-money-drawer"
                data-open={String(props.open)}
                data-nested={String(!!props.nested)}
                data-place={props.place}
                data-target={String(props.targetUsd)}
                data-gap={String(props.gapUsd ?? '')}
            />
        )
    },
}))

import { ReceiptActions } from '../ReceiptActions'

const baseVm = (overrides: Partial<ReceiptViewModel> = {}) =>
    ({
        isPendingBankRequest: false,
        isPendingRequestee: false,
        isPendingRequester: false,
        isPendingSentLink: false,
        shouldShowShareReceipt: true,
        shouldShowDownloadPdf: true,
        ...overrides,
    }) as ReceiptViewModel

function makeCardDecline({
    amount = 25,
    status = 'failed',
    declineReason = 'account credit limit exceeded',
    declineCategory = 'insufficient_balance' as 'limit_too_low' | 'insufficient_balance' | 'other' | null,
    merchantMcc = null as string | null,
    isRefund = false,
}: {
    amount?: number
    status?: string
    declineReason?: string | null
    declineCategory?: 'limit_too_low' | 'insufficient_balance' | 'other' | null
    merchantMcc?: string | null
    isRefund?: boolean
} = {}): TransactionDetails {
    return {
        id: 'card-decline-1',
        amount,
        direction: isRefund ? 'receive' : 'qr_payment',
        status,
        userName: 'Starlink',
        totalAmountCollected: 0,
        extraDataForDrawer: {
            kind: 'CARD_SPEND_AUTH',
            originalUserRole: EHistoryUserRole.SENDER,
            cardPayment: {
                merchantName: 'Starlink',
                merchantCategory: null,
                merchantCity: null,
                merchantCountry: 'US',
                merchantMcc,
                merchantLogo: null,
                merchantId: null,
                localAmount: null,
                localCurrency: null,
                declineReason,
                declineCategory,
                cancellationReason: null,
                parentRainTxId: null,
                rainTransactionId: 'rain-tx-1',
                isRefund,
                dispute: null,
            },
        },
    } as unknown as TransactionDetails
}

const receiptButtons = () =>
    screen.getAllByRole('button').filter((b) => b.closest('[data-testid="more-actions-drawer"]') === null)

const menuRows = () =>
    Array.from(screen.getByTestId('more-actions-drawer').querySelectorAll('button')).map((row) =>
        row.getAttribute('data-testid')
    )

describe('ReceiptActions — low-balance card decline Add money (TASK-25687)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        sessionStorage.clear()
        capturedDrawerProps = null
        mockWallet = {
            availableSpendableBalance: 10_000_000n,
            isSpendableBalanceReady: true,
            isSpendableBalanceSettled: true,
        }
    })

    test('shows "Add $15" primary CTA on low-balance card decline and opens nested AddMoneyDrawer', async () => {
        const setIsModalOpen = jest.fn()
        render(
            <IntlWrapper>
                <ReceiptActions
                    transaction={makeCardDecline({ amount: 25 })}
                    vm={baseVm()}
                    isPublic={false}
                    amountDisplay="$25"
                    shouldShowQrShare={false}
                    setIsModalOpen={setIsModalOpen}
                />
            </IntlWrapper>
        )

        const addButton = await screen.findByTestId('receipt-add-money')
        expect(addButton).toHaveTextContent('Add $15')
        // Strictly two buttons on the receipt: Add money + More actions
        expect(receiptButtons()).toHaveLength(2)
        expect(menuRows()).toEqual(['more-action-share-pdf', 'more-action-download', 'more-action-support'])

        fireEvent.click(addButton)

        expect(mockCapture).toHaveBeenCalledWith('receipt_action_tapped', {
            action: 'add_money',
            placement: 'primary',
            kind: 'CARD_SPEND_AUTH',
        })
        const drawer = screen.getByTestId('mock-add-money-drawer')
        expect(drawer).toHaveAttribute('data-open', 'true')
        expect(drawer).toHaveAttribute('data-nested', 'true')
        expect(drawer).toHaveAttribute('data-place', 'card_decline')
        expect(drawer).toHaveAttribute('data-target', '25')
        expect(drawer).toHaveAttribute('data-gap', '15')
        expect(setIsModalOpen).toHaveBeenLastCalledWith(true)

        act(() => capturedDrawerProps!.onDismiss())
        expect(setIsModalOpen).toHaveBeenLastCalledWith(false)
    })

    test('uses non-nested drawer when rendered on standalone receipt page (no setIsModalOpen)', async () => {
        render(
            <IntlWrapper>
                <ReceiptActions
                    transaction={makeCardDecline({ amount: 25 })}
                    vm={baseVm()}
                    isPublic={false}
                    amountDisplay="$25"
                    shouldShowQrShare={false}
                />
            </IntlWrapper>
        )

        fireEvent.click(await screen.findByTestId('receipt-add-money'))
        expect(screen.getByTestId('mock-add-money-drawer')).toHaveAttribute('data-nested', 'false')
    })

    test('shows "Add money" (never "Add $0") and keeps drawer open when balance already covers declined amount', async () => {
        mockWallet.availableSpendableBalance = 40_000_000n
        render(
            <IntlWrapper>
                <ReceiptActions
                    transaction={makeCardDecline({ amount: 25 })}
                    vm={baseVm()}
                    isPublic={false}
                    amountDisplay="$25"
                    shouldShowQrShare={false}
                    setIsModalOpen={jest.fn()}
                />
            </IntlWrapper>
        )

        const addButton = await screen.findByTestId('receipt-add-money')
        expect(addButton).toHaveTextContent('Add money')
        fireEvent.click(addButton)
        expect(screen.getByTestId('mock-add-money-drawer')).toHaveAttribute('data-open', 'true')
    })

    test('shows pending bank transfer callout after user confirms transfer', async () => {
        render(
            <IntlWrapper>
                <ReceiptActions
                    transaction={makeCardDecline({ amount: 25 })}
                    vm={baseVm()}
                    isPublic={false}
                    amountDisplay="$25"
                    shouldShowQrShare={false}
                    setIsModalOpen={jest.fn()}
                />
            </IntlWrapper>
        )

        fireEvent.click(await screen.findByTestId('receipt-add-money'))
        act(() => capturedDrawerProps!.onBankSent(true))

        expect(screen.getByTestId('receipt-add-money-bank-sent')).toBeInTheDocument()
        expect(screen.getByTestId('receipt-add-money')).toHaveTextContent('Add money another way')
    })

    test('never renders Add money on public receipts', () => {
        render(
            <IntlWrapper>
                <ReceiptActions
                    transaction={makeCardDecline({ amount: 25 })}
                    vm={baseVm({ shouldShowShareReceipt: false })}
                    isPublic={true}
                    amountDisplay="$25"
                    shouldShowQrShare={false}
                />
            </IntlWrapper>
        )

        expect(screen.queryByTestId('receipt-add-money')).not.toBeInTheDocument()
    })

    test.each([
        [
            'card spending limit exceeded',
            { declineReason: 'card spending limit exceeded', declineCategory: 'limit_too_low' as const },
        ],
        ['card locked', { declineReason: 'card locked', declineCategory: 'other' as const }],
        ['blocked mcc', { declineReason: 'blocked mcc', declineCategory: 'other' as const, merchantMcc: '6540' }],
        ['blocked merchant', { declineReason: 'blocked merchant', declineCategory: 'other' as const }],
        ['cvv2 match fail', { declineReason: 'cvv2 match fail', declineCategory: 'other' as const }],
        ['card canceled', { declineReason: 'card canceled', declineCategory: 'other' as const }],
        [
            'wallet allowance insufficient (even with legacy insufficient_balance category)',
            { declineReason: 'wallet allowance insufficient', declineCategory: 'insufficient_balance' as const },
        ],
        [
            'expiry mismatch',
            {
                declineReason: 'expiry in de14 not matching database stored expiry for this card',
                declineCategory: 'other' as const,
            },
        ],
        [
            'restricted country',
            {
                declineReason: 'block transaction from restricted countries [v3-correlation]',
                declineCategory: 'other' as const,
            },
        ],
        [
            'failed refund',
            {
                declineReason: 'account credit limit exceeded',
                declineCategory: 'insufficient_balance' as const,
                isRefund: true,
            },
        ],
        ['completed card spend', { status: 'completed', declineReason: null, declineCategory: null }],
    ])('does NOT show Add money for %s', (_label, overrides) => {
        render(
            <IntlWrapper>
                <ReceiptActions
                    transaction={makeCardDecline(overrides)}
                    vm={baseVm()}
                    isPublic={false}
                    amountDisplay="$25"
                    shouldShowQrShare={false}
                />
            </IntlWrapper>
        )

        expect(screen.queryByTestId('receipt-add-money')).not.toBeInTheDocument()
    })
})
