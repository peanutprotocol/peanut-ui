/**
 * the receipt's "Share link" re-shares a pending send link or request link;
 * both credit the sharer as inviter, so each share reports its channel. the
 * real ShareButton runs, so the channel is the one the share action picks.
 */
import React from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import posthog from 'posthog-js'
import { renderWithIntl } from '@/test-utils/intl'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import type { TransactionDetails } from '../transactionTransformer'
import type { ReceiptViewModel } from '../useReceiptViewModel'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/i18n/app/useAppTranslations', () => ({ useAppTranslations: () => (key: string) => key }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { username: 'sender' } } }) }))
jest.mock('@/hooks/useActivationStatus', () => ({ useActivationStatus: () => ({ isActivated: false }) }))
jest.mock('../useReceiptActions', () => ({
    useReceiptActions: () => ({ closeRequest: jest.fn(), rejectRequest: jest.fn(), cancelSendLink: jest.fn() }),
}))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) => (
        <button onClick={onClick}>{children}</button>
    ),
}))
jest.mock('@/components/0_Bruddle/Toast', () => ({
    useToast: () => ({ success: jest.fn(), error: jest.fn(), info: jest.fn() }),
}))
jest.mock('@/components/Global/CancelSendLinkDrawer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Setup/components/PasskeyDocsLink', () => ({ PasskeyDocsLink: () => null }))
jest.mock('../provider-actions/CancelDepositActions', () => ({ CancelDepositActions: () => null }))
jest.mock('../useReceiptReferralAction', () => ({ useReceiptReferralAction: () => null }))
jest.mock('../useRepeatPayment', () => ({ useRepeatPayment: () => null }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('../useReceiptPdfFile', () => ({
    useReceiptPdfFile: () => ({ share: jest.fn(), download: jest.fn(), busy: null, unavailable: false, error: false }),
}))
jest.mock('../ReceiptMoreActionsDrawer', () => ({ ReceiptMoreActionsDrawer: () => null }))
jest.mock('../ReceiptSupportLink', () => ({ ReceiptSupportLink: () => null }))
jest.mock('../DownloadReceiptPdfLink', () => ({ DownloadReceiptPdfLink: () => null }))

import { ReceiptActions } from '../ReceiptActions'

const capture = posthog.capture as jest.Mock

const pendingLink = (kind: 'SEND_LINK' | 'P2P_REQUEST_FULFILL', role: EHistoryUserRole) =>
    ({
        id: 'tx-1',
        status: 'pending',
        amount: 10,
        extraDataForDrawer: {
            originalType: 'TRANSACTION_INTENT',
            originalUserRole: role,
            kind,
            link: 'https://peanut.me/link-1',
        },
    }) as unknown as TransactionDetails

const vm = {
    isPendingBankRequest: false,
    isPendingRequestee: false,
    isPendingRequester: false,
    isPendingSentLink: false,
} as unknown as ReceiptViewModel

const shareLink = (transaction: TransactionDetails) => {
    renderWithIntl(
        <ReceiptActions transaction={transaction} vm={vm} isPublic={false} amountDisplay="$10" shouldShowQrShare />
    )
    fireEvent.click(screen.getByText('actions.shareLink'))
}

const originalShare = Object.getOwnPropertyDescriptor(navigator, 'share')
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
const originalSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext')

beforeEach(() => {
    capture.mockClear()
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: jest.fn().mockResolvedValue(undefined) },
    })
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
})

afterAll(() => {
    if (originalSecureContext) Object.defineProperty(window, 'isSecureContext', originalSecureContext)
    else delete (window as unknown as Record<string, unknown>).isSecureContext
    for (const [key, descriptor] of [
        ['share', originalShare],
        ['clipboard', originalClipboard],
    ] as const) {
        if (descriptor) Object.defineProperty(navigator, key, descriptor)
        else delete (navigator as unknown as Record<string, unknown>)[key]
    }
})

describe('ReceiptActions share link', () => {
    it('reports a copied send link as one send_link_shared with its channel', async () => {
        shareLink(pendingLink('SEND_LINK', EHistoryUserRole.SENDER))

        await waitFor(() => expect(capture).toHaveBeenCalledTimes(1))
        expect(capture).toHaveBeenCalledWith('send_link_shared', { amount: '10', channel: 'copy_link' })
    })

    it('reports a request link shared through the sheet as one invite_link_shared payment link', async () => {
        Object.defineProperty(navigator, 'share', { configurable: true, value: jest.fn().mockResolvedValue(undefined) })

        shareLink(pendingLink('P2P_REQUEST_FULFILL', EHistoryUserRole.RECIPIENT))

        await waitFor(() => expect(capture).toHaveBeenCalledTimes(1))
        expect(capture).toHaveBeenCalledWith('invite_link_shared', {
            source: 'transaction_receipt',
            link_type: 'payment_link',
            channel: 'native_share',
        })
    })
})
