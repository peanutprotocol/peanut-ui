jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { isCapacitor } from '@/utils/capacitor'
import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import type { TransactionDetails } from '../transactionTransformer'
import type { ReceiptViewModel } from '../useReceiptViewModel'
import type { ReceiptMoreAction } from '../ReceiptMoreActionsDrawer'

jest.mock('next-intl', () => ({ useLocale: () => 'en' }))
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
import posthog from 'posthog-js'
const mockCapture = posthog.capture as jest.Mock
jest.mock('@/i18n/app/useAppTranslations', () => ({ useAppTranslations: () => (key: string) => key }))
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
jest.mock('@/components/Global/CancelSendLinkDrawer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
// the share sheet and the clipboard copy are ShareButton's own (its tests);
// here it only has to receive the receipt link
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: ({
        children,
        url,
        title,
        onClick,
    }: {
        children?: React.ReactNode
        url?: string
        title?: string
        onClick?: () => void
    }) => (
        <button data-testid="link-share" data-url={url} data-title={title} onClick={onClick}>
            {children}
        </button>
    ),
}))
const mockPdfShare = jest.fn()
const mockPdfDownload = jest.fn()
let mockPdfBusy: 'share' | 'download' | null = null
jest.mock('../useReceiptPdfFile', () => ({
    useReceiptPdfFile: jest.fn(() => ({
        share: mockPdfShare,
        download: mockPdfDownload,
        busy: mockPdfBusy,
        unavailable: false,
        error: false,
    })),
}))
const mockOpenReceiptPdfUrl = jest.fn()
jest.mock('../receipt-pdf-link.utils', () => ({
    ...jest.requireActual('../receipt-pdf-link.utils'),
    openReceiptPdfUrl: (path: string) => mockOpenReceiptPdfUrl(path),
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' }, accounts: [] } }) }))
jest.mock('@/features/pix/usePixKeySend', () => ({ usePixKeySend: () => ({ via: 'pay', block: null }) }))
jest.mock('../useReceiptReferralAction', () => ({ useReceiptReferralAction: () => null }))
jest.mock('@/components/Setup/components/PasskeyDocsLink', () => ({ PasskeyDocsLink: () => null }))
jest.mock('../provider-actions/CancelDepositActions', () => ({
    CancelDepositActions: ({ confirmOpen }: { confirmOpen: boolean }) => (
        <div data-testid="cancel-confirm-host" data-confirm-open={String(confirmOpen)} />
    ),
}))
jest.mock('../ReceiptSupportLink', () => ({ ReceiptSupportLink: () => <div data-testid="support-link" /> }))
jest.mock('../DownloadReceiptPdfLink', () => ({ DownloadReceiptPdfLink: () => <div data-testid="public-download" /> }))
// the drawer mock surfaces its rows as buttons so the menu is testable
jest.mock('../ReceiptMoreActionsDrawer', () => ({
    ReceiptMoreActionsDrawer: ({ open, actions }: { open: boolean; actions: ReceiptMoreAction[] }) => (
        <div data-testid="more-actions-drawer" data-open={open}>
            {actions.map((action) => (
                <button
                    key={action.title + action.icon}
                    data-testid={action['data-testid']}
                    data-share-url={action.shareUrl}
                    data-share-title={action.shareTitle}
                    onClick={action.onSelect}
                    disabled={action.disabled}
                >
                    {action.title}
                </button>
            ))}
        </div>
    ),
}))

// the real function, watched: both entry points must hand it the payment and add no rule of their own
jest.mock('../startBillSplit', () => {
    const actual = jest.requireActual('../startBillSplit')
    return { startBillSplit: jest.fn(actual.startBillSplit) }
})

import { ReceiptActions } from '../ReceiptActions'
import { startBillSplit } from '../startBillSplit'
import { peekSplitPayee } from '../splitBillPayee'
import { clearRepeatDraft, peekRepeatDraft } from '@/features/payments/shared/repeat-draft'

const vm = (overrides: Partial<ReceiptViewModel> = {}) =>
    ({
        isPendingBankRequest: false,
        isPendingRequestee: false,
        isPendingRequester: false,
        isPendingSentLink: false,
        shouldShowShareReceipt: true,
        shouldShowDownloadPdf: true,
        ...overrides,
    }) as ReceiptViewModel

/** `publicReceipt` is the API's per-entry flag (TASK-24141). */
const transaction = (kind: string, { publicReceipt, link }: { publicReceipt?: boolean; link?: string } = {}) =>
    ({
        id: 'entry-1',
        amount: 10,
        direction: 'send',
        status: 'completed',
        userName: 'recipient',
        totalAmountCollected: 0,
        extraDataForDrawer: {
            kind,
            link,
            publicReceipt,
            originalUserRole: EHistoryUserRole.SENDER,
        },
    }) as unknown as TransactionDetails

const renderActions = (tx: TransactionDetails, viewModel: ReceiptViewModel, isPublic = false) =>
    render(
        <ReceiptActions
            transaction={tx}
            vm={viewModel}
            isPublic={isPublic}
            amountDisplay="$10"
            shouldShowQrShare={false}
        />
    )

/** The More actions rows, in menu order. */
const menuRows = () =>
    Array.from(screen.getByTestId('more-actions-drawer').querySelectorAll('button')).map((row) =>
        row.getAttribute('data-testid')
    )

/** The buttons on the receipt itself, outside the More actions drawer. */
const receiptButtons = () =>
    screen.getAllByRole('button').filter((b) => b.closest('[data-testid="more-actions-drawer"]') === null)

describe('ReceiptActions hierarchy (TASK-22452, TASK-24141)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockPdfBusy = null
    })

    test('public P2P receipt: Share receipt sends the link, the PDF moves to More actions', () => {
        renderActions(transaction('DIRECT_TRANSFER', { publicReceipt: true }), vm())

        const share = screen.getByTestId('link-share')
        expect(share).toHaveTextContent('actions.shareReceipt')
        expect(share).toHaveAttribute('data-url', expect.stringContaining('/receipt/entry-1?kind=DIRECT_TRANSFER'))
        expect(share).toHaveAttribute('data-title', 'officialReceipt.pdf.title')
        expect(screen.queryByTestId('pdf-share')).not.toBeInTheDocument()
        // two buttons at most: the link share and More actions
        expect(receiptButtons()).toHaveLength(2)
        expect(menuRows()).toEqual(['more-action-share-pdf', 'more-action-download', 'more-action-support'])
        expect(screen.getByTestId('more-action-share-pdf')).toHaveTextContent('actions.sharePdf')
        expect(screen.getByTestId('more-action-download')).toHaveTextContent('actions.downloadPdf')
        // support moved into the drawer — no separate footer link
        expect(screen.queryByTestId('support-link')).not.toBeInTheDocument()
    })

    test.each(['QR_PAY', 'CARD_SPEND_CLEAR'])(
        'public %s receipt: the link is the primary and Split this bill is the first More actions row',
        (kind) => {
            renderActions(transaction(kind, { publicReceipt: true }), vm())

            expect(screen.getByTestId('link-share')).toHaveAttribute(
                'data-url',
                expect.stringContaining(`/receipt/entry-1?kind=${kind}`)
            )
            expect(receiptButtons()).toHaveLength(2)
            expect(menuRows()).toEqual([
                'more-action-split',
                'more-action-share-pdf',
                'more-action-download',
                'more-action-support',
            ])
            expect(screen.getByTestId('more-action-split')).toHaveTextContent('actions.splitBill')
        }
    )

    test('the Split this bill row closes the menu and opens the split request', () => {
        renderActions(transaction('QR_PAY', { publicReceipt: true }), vm())

        fireEvent.click(screen.getByTestId('more-actions-trigger'))
        expect(screen.getByTestId('more-actions-drawer')).toHaveAttribute('data-open', 'true')
        fireEvent.click(screen.getByTestId('more-action-split'))

        expect(screen.getByTestId('more-actions-drawer')).toHaveAttribute('data-open', 'false')
        expect(mockPush).toHaveBeenCalledTimes(1)
        expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/request\?bill=10&payee=\w+$/))
    })

    test('Split this bill on a card payment names the merchant in the link', () => {
        renderActions({ ...transaction('CARD_SPEND_CLEAR'), userName: 'Corner Cafe' }, vm())
        fireEvent.click(screen.getByText('actions.splitBill'))
        expect(mockPush).toHaveBeenCalledWith('/request?bill=10&merchant=Corner%20Cafe')
    })

    test.each([
        ['a Pix key with its owner', { userName: 'Jane Doe', nameDetail: 'jane@example.com' }, 'Jane Doe'],
        // the owner lookup missed: the provider's receipt names the payee and nothing marks the key
        ['a Pix key without an owner', { userName: 'Jane Doe' }, 'Jane Doe'],
        ['a bare key for a name', { userName: '+5511999999999' }, null],
    ])('Split this bill on a payment to %s keeps the payee out of the link', (_, names, left) => {
        renderActions({ ...transaction('QR_PAY'), ...names }, vm())
        fireEvent.click(screen.getByText('actions.splitBill'))
        expect(startBillSplit).toHaveBeenCalledWith('u1', { kind: 'QR_PAY', amount: 10, payeeName: names.userName })
        const url: string = mockPush.mock.lastCall[0]
        expect(url).toMatch(left ? /^\/request\?bill=10&payee=\w+$/ : /^\/request\?bill=10$/)
        expect(peekSplitPayee('u1', new URLSearchParams(url.split('?')[1]).get('payee'))).toBe(left)
    })

    test('the More actions rows of a public receipt fire their actions', () => {
        renderActions(transaction('QR_PAY', { publicReceipt: true }), vm())

        fireEvent.click(screen.getByTestId('more-actions-trigger'))
        fireEvent.click(screen.getByTestId('more-action-share-pdf'))
        expect(mockPdfShare).toHaveBeenCalledTimes(1)
        // a public receipt downloads from its url (anchor on web) — never
        // through the authenticated file hook
        fireEvent.click(screen.getByTestId('more-action-download'))
        // the receipt state rides the url so the cdn never answers for an older state
        expect(mockOpenReceiptPdfUrl).toHaveBeenCalledWith(
            expect.stringMatching(/^\/receipt\/entry-1\/pdf\?kind=QR_PAY&locale=en&v=.+/)
        )
        expect(mockPdfDownload).not.toHaveBeenCalled()
    })

    test('no public receipt, not splittable: the PDF share stays the primary', () => {
        // the stamped pay link is not a receipt — it is never shared as one
        renderActions(transaction('DIRECT_TRANSFER', { link: 'https://peanut.me/recipient' }), vm())

        expect(screen.queryByTestId('link-share')).not.toBeInTheDocument()
        expect(screen.getByTestId('pdf-share')).toHaveTextContent('actions.shareReceipt')
        fireEvent.click(screen.getByTestId('pdf-share'))
        expect(mockPdfShare).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId('public-download')).not.toBeInTheDocument()
        expect(menuRows()).toEqual(['more-action-download', 'more-action-support'])
    })

    test('no public receipt, splittable: Split this bill is the primary, the PDF share joins the drawer', () => {
        renderActions(transaction('QR_PAY'), vm())

        expect(screen.queryByTestId('link-share')).not.toBeInTheDocument()
        expect(screen.queryByTestId('pdf-share')).not.toBeInTheDocument()
        const split = screen.getByText('actions.splitBill')
        expect(receiptButtons()).toHaveLength(2)
        expect(menuRows()).toEqual(['more-action-share-pdf', 'more-action-download', 'more-action-support'])

        fireEvent.click(split)
        expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/request\?bill=10&payee=\w+$/))
    })

    test('a receipt waiting for a send or request decision never offers the link', () => {
        renderActions(
            transaction('P2P_REQUEST_FULFILL', { publicReceipt: true }),
            vm({ isPendingRequester: true, shouldShowShareReceipt: false, shouldShowDownloadPdf: false })
        )

        expect(screen.queryByTestId('link-share')).not.toBeInTheDocument()
        expect(screen.queryByTestId('pdf-share')).not.toBeInTheDocument()
        expect(screen.queryByTestId('more-actions-trigger')).not.toBeInTheDocument()
    })

    test('a private receipt downloads through the authenticated file hook', () => {
        renderActions(transaction('CARD_SPEND_CLEAR'), vm())

        fireEvent.click(screen.getByTestId('more-action-download'))
        expect(mockPdfDownload).toHaveBeenCalledTimes(1)
        expect(mockOpenReceiptPdfUrl).not.toHaveBeenCalled()
    })

    test('pending file actions disable the file rows, not the url download', () => {
        mockPdfBusy = 'download'
        renderActions(transaction('CARD_SPEND_CLEAR'), vm())
        expect(screen.getByTestId('more-action-share-pdf')).toBeDisabled()
        expect(screen.getByTestId('more-action-download')).toBeDisabled()

        jest.clearAllMocks()
        mockPdfBusy = 'download'
        renderActions(transaction('QR_PAY', { publicReceipt: true }), vm())
        // the url path has no fetch to double-run — it stays enabled
        expect(screen.getAllByTestId('more-action-download').at(-1)).toBeEnabled()
        expect(screen.getAllByTestId('more-action-share-pdf').at(-1)).toBeDisabled()
    })

    test('public receipt: download is the one primary and no account actions render', () => {
        renderActions(transaction('QR_PAY', { publicReceipt: true }), vm({ shouldShowShareReceipt: false }), true)

        expect(screen.getByTestId('public-download')).toBeInTheDocument()
        expect(screen.queryByTestId('link-share')).not.toBeInTheDocument()
        expect(screen.queryByText('actions.splitBill')).not.toBeInTheDocument()
        expect(screen.queryByTestId('more-actions-trigger')).not.toBeInTheDocument()
        expect(screen.queryByTestId('more-action-share-pdf')).not.toBeInTheDocument()
        // support stays reachable outside the drawer
        expect(screen.getByTestId('support-link')).toBeInTheDocument()
    })

    // TASK-25833: the payback receipt gave no way to reach Rewards
    describe('a Rewards payback receipt', () => {
        test('See Rewards is the primary and opens /rewards; Share receipt is the first More actions row', () => {
            renderActions(transaction('REWARD_PAYOUT', { publicReceipt: true }), vm())

            const primary = screen.getByTestId('see-rewards')
            expect(primary).toHaveTextContent('actions.seeRewards')
            expect(screen.queryByTestId('link-share')).not.toBeInTheDocument()
            // one primary, then More actions
            expect(receiptButtons()).toHaveLength(2)
            // one share row: the link. the pdf stays as a download
            expect(menuRows()).toEqual(['more-action-share-link', 'more-action-download', 'more-action-support'])
            expect(screen.queryByTestId('more-action-share-pdf')).not.toBeInTheDocument()
            expect(screen.getByTestId('more-action-share-link')).toHaveTextContent('actions.shareReceipt')

            fireEvent.click(primary)
            expect(mockPush).toHaveBeenCalledWith('/rewards')
            expect(mockCapture).toHaveBeenCalledWith('receipt_action_tapped', {
                action: 'see_rewards',
                placement: 'primary',
                kind: 'REWARD_PAYOUT',
            })
        })

        test('the Share receipt row carries the receipt link, and its tap closes the menu', () => {
            renderActions(transaction('REWARD_PAYOUT', { publicReceipt: true }), vm())

            fireEvent.click(screen.getByTestId('more-actions-trigger'))
            const row = screen.getByTestId('more-action-share-link')
            // the drawer's share row (ReceiptShareLinkRow) shares this link after the tap
            expect(row).toHaveAttribute(
                'data-share-url',
                expect.stringContaining('/receipt/entry-1?kind=REWARD_PAYOUT')
            )
            expect(row).toHaveAttribute('data-share-title', 'officialReceipt.pdf.title')
            fireEvent.click(row)

            expect(screen.getByTestId('more-actions-drawer')).toHaveAttribute('data-open', 'false')
            expect(mockCapture).toHaveBeenCalledWith('receipt_action_tapped', {
                action: 'share_link',
                placement: 'more_actions',
                kind: 'REWARD_PAYOUT',
            })
            expect(mockPush).not.toHaveBeenCalled()
        })

        test('with no public link, See Rewards still leads and the PDF share stays in More actions', () => {
            renderActions(transaction('REWARD_PAYOUT'), vm())

            expect(screen.getByTestId('see-rewards')).toBeInTheDocument()
            expect(screen.queryByTestId('pdf-share')).not.toBeInTheDocument()
            expect(menuRows()).toEqual(['more-action-share-pdf', 'more-action-download', 'more-action-support'])
        })

        test('its public page is unchanged: download, no Rewards button, no More actions', () => {
            renderActions(
                transaction('REWARD_PAYOUT', { publicReceipt: true }),
                vm({ shouldShowShareReceipt: false }),
                true
            )

            expect(screen.getByTestId('public-download')).toBeInTheDocument()
            expect(screen.queryByTestId('see-rewards')).not.toBeInTheDocument()
            expect(screen.queryByTestId('more-actions-trigger')).not.toBeInTheDocument()
            expect(screen.queryByTestId('more-action-share-link')).not.toBeInTheDocument()
        })

        test('a perk reward keeps Share receipt as its primary', () => {
            renderActions(transaction('PERK_REWARD', { publicReceipt: true }), vm())

            expect(screen.getByTestId('link-share')).toHaveTextContent('actions.shareReceipt')
            expect(screen.queryByTestId('see-rewards')).not.toBeInTheDocument()
            expect(menuRows()).not.toContain('more-action-share-link')
            // every other receipt keeps the pdf share in More actions
            expect(menuRows()).toContain('more-action-share-pdf')
        })
    })

    const pendingDeposit = (publicReceipt?: boolean) =>
        ({
            ...transaction('ONRAMP'),
            direction: 'bank_deposit',
            status: 'pending',
            extraDataForDrawer: {
                kind: 'ONRAMP',
                provider: 'BRIDGE',
                publicReceipt,
                depositInstructions: { deposit_message: 'BRGTESTREF' },
            },
        }) as unknown as TransactionDetails
    const pendingBankRequest = {
        ...transaction('P2P_REQUEST_FULFILL'),
        status: 'pending',
        extraDataForDrawer: {
            kind: 'P2P_REQUEST_FULFILL',
            originalUserRole: EHistoryUserRole.SENDER,
            fulfillmentType: 'bridge',
        },
    } as unknown as TransactionDetails

    test.each([
        ['pending bank deposit', pendingDeposit(), vm(), 'pdf-share', 'actions.cancelDeposit'],
        [
            'pending bank deposit with a public receipt',
            pendingDeposit(true),
            vm(),
            'link-share',
            'actions.cancelDeposit',
        ],
        [
            'pending bank-paid request (sender)',
            pendingBankRequest,
            vm({ isPendingBankRequest: true }),
            'pdf-share',
            'actions.cancelDepositRequest',
        ],
    ])(
        '%s: share is the primary, cancel is a More actions row that opens the confirm',
        (_, tx, viewModel, primary, label) => {
            render(
                <ReceiptActions
                    transaction={tx}
                    vm={viewModel}
                    isPublic={false}
                    amountDisplay="$10"
                    shouldShowQrShare={false}
                    setIsLoading={jest.fn()}
                    onClose={jest.fn()}
                />
            )

            // two buttons at most: share + more actions, never a cancel button
            expect(screen.getByTestId(primary)).toBeInTheDocument()
            expect(screen.getByTestId('more-actions-trigger')).toBeInTheDocument()
            expect(receiptButtons()).toHaveLength(2)

            const confirmHost = screen.getByTestId('cancel-confirm-host')
            expect(confirmHost).toHaveAttribute('data-confirm-open', 'false')
            expect(screen.getByTestId('more-action-cancel')).toHaveTextContent(label)

            fireEvent.click(screen.getByTestId('more-actions-trigger'))
            fireEvent.click(screen.getByTestId('more-action-cancel'))
            // the row closes the menu and opens the shared confirm
            expect(screen.getByTestId('more-actions-drawer')).toHaveAttribute('data-open', 'false')
            expect(confirmHost).toHaveAttribute('data-confirm-open', 'true')
        }
    )

    test('pending → completed → pending: the confirm stays closed and the parent lock is released', () => {
        const setIsModalOpen = jest.fn()
        const props = {
            vm: vm(),
            isPublic: false,
            amountDisplay: '$10',
            shouldShowQrShare: false,
            setIsLoading: jest.fn(),
            onClose: jest.fn(),
            setIsModalOpen,
        }
        const { rerender } = render(<ReceiptActions transaction={pendingDeposit()} {...props} />)
        fireEvent.click(screen.getByTestId('more-action-cancel'))
        expect(screen.getByTestId('cancel-confirm-host')).toHaveAttribute('data-confirm-open', 'true')
        expect(setIsModalOpen).toHaveBeenLastCalledWith(true)

        const completed = { ...pendingDeposit(), status: 'completed' } as unknown as TransactionDetails
        rerender(<ReceiptActions transaction={completed} {...props} />)
        expect(screen.queryByTestId('cancel-confirm-host')).not.toBeInTheDocument()
        expect(setIsModalOpen).toHaveBeenLastCalledWith(false)

        // a stale refetch shows the entry as pending again
        rerender(<ReceiptActions transaction={pendingDeposit()} {...props} />)
        expect(screen.getByTestId('cancel-confirm-host')).toHaveAttribute('data-confirm-open', 'false')
        expect(setIsModalOpen).toHaveBeenLastCalledWith(false)
    })
})

test('native Download PDF uses the file bridge for public receipts too', () => {
    ;(isCapacitor as jest.Mock).mockReturnValue(true)
    try {
        renderActions(transaction('OFFRAMP', { publicReceipt: true }), vm())
        fireEvent.click(screen.getByTestId('more-action-download'))
        expect(mockPdfDownload).toHaveBeenCalled()
        expect(mockOpenReceiptPdfUrl).not.toHaveBeenCalled()
    } finally {
        ;(isCapacitor as jest.Mock).mockReturnValue(false)
    }
})

/**
 * Every receipt action records one `receipt_action_tapped` with what was
 * tapped and where it sat, so the link primary and the More actions rows can
 * be compared (TASK-24141). The tap is recorded, not its outcome.
 */
describe('receipt action events (TASK-24141)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockPdfBusy = null
    })

    const tapped = (action: string, placement: string, kind: string) =>
        expect(mockCapture).toHaveBeenCalledWith('receipt_action_tapped', { action, placement, kind })

    test('the link primary records share_link', () => {
        renderActions(transaction('DIRECT_TRANSFER', { publicReceipt: true }), vm())

        fireEvent.click(screen.getByTestId('link-share'))
        tapped('share_link', 'primary', 'DIRECT_TRANSFER')
        expect(mockCapture).toHaveBeenCalledTimes(1)
    })

    test('the More actions rows record split, share_pdf and download_pdf', () => {
        renderActions(transaction('QR_PAY', { publicReceipt: true }), vm())

        fireEvent.click(screen.getByTestId('more-action-split'))
        tapped('split', 'more_actions', 'QR_PAY')
        fireEvent.click(screen.getByTestId('more-action-share-pdf'))
        tapped('share_pdf', 'more_actions', 'QR_PAY')
        expect(mockPdfShare).toHaveBeenCalledTimes(1)
        fireEvent.click(screen.getByTestId('more-action-download'))
        tapped('download_pdf', 'more_actions', 'QR_PAY')
        expect(mockCapture).toHaveBeenCalledTimes(3)
    })

    test('a Split this bill primary records split as primary', () => {
        renderActions(transaction('QR_PAY'), vm())

        fireEvent.click(screen.getByText('actions.splitBill'))
        tapped('split', 'primary', 'QR_PAY')
    })

    test('a PDF share primary records share_pdf as primary', () => {
        renderActions(transaction('DIRECT_TRANSFER'), vm())

        fireEvent.click(screen.getByTestId('pdf-share'))
        tapped('share_pdf', 'primary', 'DIRECT_TRANSFER')
        expect(mockPdfShare).toHaveBeenCalledTimes(1)
    })
})

describe('Send again (TASK-25462)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        clearRepeatDraft()
        ;(isCapacitor as jest.Mock).mockReturnValue(false)
    })

    const sentToHugo = (overrides: Record<string, unknown> = {}) =>
        ({
            ...transaction('DIRECT_TRANSFER', { publicReceipt: true }),
            amount: 20.5,
            memo: 'Lunch',
            isPeerActuallyUser: true,
            peer: { username: 'hugo' },
            ...overrides,
        }) as unknown as TransactionDetails

    test('a completed send to a Peanut user: Share receipt and More actions stay the two buttons, Send again leads the menu', () => {
        renderActions(sentToHugo(), vm())

        expect(receiptButtons().map((b) => b.getAttribute('data-testid'))).toEqual([
            'link-share',
            'more-actions-trigger',
        ])
        expect(menuRows()[0]).toBe('more-action-repeat')
        expect(screen.getByTestId('more-action-repeat')).toHaveTextContent('actions.sendAgain')
    })

    test('the tap opens the send screen with the amount and note as a suggestion', () => {
        renderActions(sentToHugo(), vm())

        fireEvent.click(screen.getByTestId('more-action-repeat'))

        expect(mockPush).toHaveBeenCalledWith('/send/hugo')
        expect(peekRepeatDraft('user')).toEqual({ to: 'user', username: 'hugo', amount: '20.5', message: 'Lunch' })
        expect(mockCapture).toHaveBeenCalledWith('receipt_action_tapped', {
            action: 'send_again',
            placement: 'more_actions',
            kind: 'DIRECT_TRANSFER',
        })
    })

    test('native routes the send through the query, and a send without a note offers none', () => {
        ;(isCapacitor as jest.Mock).mockReturnValue(true)
        renderActions(sentToHugo({ memo: undefined }), vm())

        fireEvent.click(screen.getByTestId('more-action-repeat'))

        expect(mockPush).toHaveBeenCalledWith('/send?recipient=hugo')
        expect(peekRepeatDraft('user')).toEqual({ to: 'user', username: 'hugo', amount: '20.5', message: undefined })
    })

    test('the public receipt page never offers it', () => {
        renderActions(sentToHugo(), vm(), true)
        expect(screen.queryByTestId('more-action-repeat')).not.toBeInTheDocument()
    })

    test('a paid request has no Send again', () => {
        renderActions(sentToHugo({ extraDataForDrawer: { kind: 'P2P_REQUEST_FULFILL', publicReceipt: true } }), vm())
        expect(screen.queryByTestId('more-action-repeat')).not.toBeInTheDocument()
    })
})
