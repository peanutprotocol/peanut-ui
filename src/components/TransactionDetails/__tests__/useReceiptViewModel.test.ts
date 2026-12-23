import { normalizeResidence } from '@/utils/residence-profile'
// Locks the receipt view model's behaviour for the canonical TI wire shape.
// Two surfaces:
//   1. The "cancelled-sendlink-sender keeps its data" exemption (memo,
//      attachment, token+network visible) — fixed in PR #1966.
//   2. Wire-shape contract for the kind-keyed gates — every row arrives
//      as `originalType='TRANSACTION_INTENT'` + `kind=<IntentKind>`; the
//      view model must light up the right rows from that pair.
import { renderHook } from '@testing-library/react'
import { useReceiptViewModel } from '../useReceiptViewModel'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import type { TransactionDetails } from '../transactionTransformer'
import type { ReceiptSurface } from '../transaction-types'

jest.mock('@/assets', () => ({}))
jest.mock('@/assets/payment-apps', () => ({ MERCADO_PAGO: '', PIX: '' }))

let mockResidence: string | undefined
let mockUser: { username: string; fullName: string; showFullName: boolean } | undefined
jest.mock('@/context/authContext', () => ({
    useOptionalAuth: () => ({ user: { user: mockUser, residence: normalizeResidence({ verified: mockResidence }) } }),
}))

const baseTx: TransactionDetails = {
    id: 'tx-1',
    amount: '5',
    currency: { code: 'USD', symbol: '$' },
    direction: 'send',
    status: 'pending',
    createdAt: '2026-05-01T00:00:00.000Z',
    txHash: '0xtxhash',
    memo: 'pizza money',
    attachmentUrl: 'https://example.com/receipt.png',
    fee: 0,
    points: 0,
    sourceView: 'history',
    tokenSymbol: 'USDC',
    tokenDisplayDetails: {
        tokenSymbol: 'USDC',
        chainName: 'Polygon',
        tokenIcon: '',
        chainIcon: '',
    },
    extraDataForDrawer: {
        originalType: 'TRANSACTION_INTENT',
        originalUserRole: EHistoryUserRole.SENDER,
        kind: 'SEND_LINK',
    },
} as unknown as TransactionDetails

const withDrawer = (overrides: Record<string, unknown>, drawerOverrides: Record<string, unknown>): TransactionDetails =>
    ({
        ...baseTx,
        ...overrides,
        extraDataForDrawer: { ...(baseTx.extraDataForDrawer as Record<string, unknown>), ...drawerOverrides },
    }) as unknown as TransactionDetails

// a public receipt is always a page; an in-app one defaults to the drawer
const renderConfig = (
    tx: TransactionDetails,
    isPublic = false,
    surface: ReceiptSurface = isPublic ? 'page' : 'drawer'
) => renderHook(() => useReceiptViewModel(tx, { isPublic, surface })).result.current.rowVisibilityConfig

const senderSendLink = (status: string): TransactionDetails =>
    withDrawer({ status }, { originalUserRole: EHistoryUserRole.SENDER, kind: 'SEND_LINK' })

const cancelledBankWithdraw = (): TransactionDetails =>
    withDrawer(
        { status: 'cancelled', direction: 'bank_withdraw' },
        { originalUserRole: EHistoryUserRole.SENDER, kind: 'OFFRAMP' }
    )

// A non-USD card refund: `direction: 'receive'` (set by the cardRefund
// strategy), carries FX currency, and is flagged as a card entry via the
// cardPayment block on the drawer.
const cardRefund = (overrides: Record<string, unknown> = {}): TransactionDetails =>
    withDrawer(
        {
            direction: 'receive',
            status: 'completed',
            currency: { code: 'ARS', symbol: '$' },
            ...overrides,
        },
        { kind: 'CARD_REFUND', cardPayment: { isRefund: true }, receipt: { exchange_rate: '1412' } }
    )

describe('useReceiptViewModel — card exchange-rate row', () => {
    test('shows the FX rate row for a non-USD card refund (direction=receive)', () => {
        // Regression: the direction allow-list (bank_deposit/qr_payment/
        // bank_withdraw) misses card refunds, which arrive as `receive`. The
        // card-entry predicate fills that gap so the refund shows the same FX
        // rate its matching spend does.
        const config = renderConfig(cardRefund())
        expect(config.exchangeRate).toBe(true)
    })

    test('still suppresses the FX rate row for a USD card refund', () => {
        const config = renderConfig(cardRefund({ currency: { code: 'USD', symbol: '$' } }))
        expect(config.exchangeRate).toBe(false)
    })

    test('shows the FX rate for an OFFRAMP viewed from the send-link-claim side (direction=send)', () => {
        // An OFFRAMP renders as direction `send`/`receive`/`bank_claim` (not
        // just `bank_withdraw`) on the claim + multi-user paths. The old
        // direction allow-list hid the FX row for those; gating on the OFFRAMP
        // *kind* shows it — these are genuine USD→fiat conversions. Locks that
        // intended generalization.
        const offrampAsSend = withDrawer(
            { direction: 'send', status: 'completed', currency: { code: 'ARS', symbol: '$' } },
            { kind: 'OFFRAMP', receipt: { exchange_rate: '1412' } }
        )
        expect(renderConfig(offrampAsSend).exchangeRate).toBe(true)
    })
})

describe('useReceiptViewModel — cancelled sendlink sender', () => {
    test('shows memo + attachment + token/network when sender cancels their own sendlink', () => {
        const config = renderConfig(senderSendLink('cancelled'))
        expect(config.comment).toBe(true)
        expect(config.attachment).toBe(true)
        expect(config.tokenAndNetwork).toBe(true)
        expect(config.statusDate).toBe(true)
    })

    test('keeps the legacy suppress for a still-pending sender-side sendlink', () => {
        // Pre-cancel state: token+network row is intentionally suppressed
        // (sender already sees that at the top of the drawer); other fields
        // remain visible as before.
        const config = renderConfig(senderSendLink('pending'))
        expect(config.tokenAndNetwork).toBe(false)
        expect(config.comment).toBe(true)
        expect(config.attachment).toBe(true)
    })

    test('still hides memo + attachment for non-sendlink cancelled flows', () => {
        // Bank withdraws genuinely null out their fields on cancel — gates
        // still apply.
        const config = renderConfig(cancelledBankWithdraw())
        expect(config.comment).toBe(false)
        expect(config.attachment).toBe(false)
        // Pre-existing behaviour: tokenAndNetwork has no global `status !==
        // 'cancelled'` gate — only the !isPeanutWalletToken suppress and the
        // sendlink-sender pre-cancel hide. Cancelled non-sendlinks with a
        // non-peanut-wallet token surface this row. Locked so a future
        // status-blanket gate doesn't sneak in.
        expect(config.tokenAndNetwork).toBe(true)
    })
})

describe('sender reference row (bank deposits)', () => {
    const bankDeposit = (senderReference?: string): TransactionDetails =>
        withDrawer({ status: 'completed', direction: 'bank_deposit' }, { kind: 'ONRAMP', senderReference })

    it('shows when the deposit carries the payer reference', () => {
        expect(renderConfig(bankDeposit('INVOICE 4471')).senderReference).toBe(true)
    })

    it('stays hidden when the API sends none', () => {
        expect(renderConfig(bankDeposit()).senderReference).toBe(false)
    })

    it('never shows on another kind, even if the field is present', () => {
        const send = withDrawer({ status: 'completed' }, { kind: 'DIRECT_TRANSFER', senderReference: 'x' })
        expect(renderConfig(send).senderReference).toBe(false)
    })

    it('never shows on a public receipt — the payer reference is for the owner', () => {
        // The backend withholds it from a public receipt, but the public page
        // renders this same component tree, so the gate is repeated here.
        expect(renderConfig(bankDeposit('INVOICE 4471'), true).senderReference).toBe(false)
    })
})

describe('payment reference row (bank withdrawals)', () => {
    const withdraw = (paymentReference?: string, status = 'completed'): TransactionDetails =>
        withDrawer({ status, direction: 'bank_withdraw' }, { kind: 'OFFRAMP', paymentReference })

    it('shows the owner the reference we sent with the payout', () => {
        expect(renderConfig(withdraw('hello world')).paymentReference).toBe(true)
    })

    it('stays hidden when the API sends none — an older API, or a rail that takes none', () => {
        expect(renderConfig(withdraw()).paymentReference).toBe(false)
        expect(renderConfig(withdraw('')).paymentReference).toBe(false)
    })

    it('never shows on a public receipt — the reference is for the owner', () => {
        expect(renderConfig(withdraw('hello world'), true).paymentReference).toBe(false)
    })
})

describe('return reference row (deposits a bank sent back)', () => {
    const returned = (returnReference?: string): TransactionDetails =>
        withDrawer({ status: 'refunded', direction: 'bank_deposit' }, { kind: 'ONRAMP', returnReference })

    it('shows only to the owner, and only once the API sends a reference', () => {
        expect(renderConfig(returned('TEST-RETURN-REF')).returnReference).toBe(true)
        expect(renderConfig(returned()).returnReference).toBe(false)
        expect(renderConfig(returned('TEST-RETURN-REF'), true).returnReference).toBe(false)
    })
})

describe('date rows — Created plus one status row', () => {
    const dated = (overrides: Record<string, unknown>) =>
        withDrawer({ createdAt: '2026-05-01T10:00:00.000Z', ...overrides }, { kind: 'OFFRAMP' })

    it('a pending receipt shows Created only', () => {
        const config = renderConfig(dated({ status: 'pending' }))
        expect(config.createdAt).toBe(true)
        expect(config.statusDate).toBe(false)
    })

    it('a completed receipt shows Created and Completed', () => {
        const config = renderConfig(dated({ status: 'completed', completedAt: '2026-05-01T12:00:00.000Z' }))
        expect(config.createdAt).toBe(true)
        expect(config.statusDate).toBe(true)
    })

    it('Created drops out when it prints the same minute as the status row', () => {
        const config = renderConfig(dated({ status: 'completed', completedAt: '2026-05-01T10:00:40.000Z' }))
        expect(config.createdAt).toBe(false)
        expect(config.statusDate).toBe(true)
    })

    it('a cancelled receipt shows Created and Cancelled', () => {
        const config = renderConfig(dated({ status: 'cancelled', cancelledDate: '2026-05-02T09:00:00.000Z' }))
        expect(config.createdAt).toBe(true)
        expect(config.statusDate).toBe(true)
    })

    it('a refunded receipt shows Created and Refunded', () => {
        const config = renderConfig(dated({ status: 'refunded', date: '2026-05-03T09:00:00.000Z' }))
        expect(config.createdAt).toBe(true)
        expect(config.statusDate).toBe(true)
    })
})

describe('conversion rows — one conversion, one row', () => {
    const eurDeposit = (status: string) =>
        withDrawer(
            {
                status,
                direction: 'bank_deposit',
                amount: 24.32,
                currency: { code: 'EUR', amount: '21.33' },
            },
            { kind: 'ONRAMP', receipt: { exchange_rate: '0.8769' } }
        )

    it('settled: the rate folds into the Converted row, no separate Exchange rate row', () => {
        const config = renderConfig(eurDeposit('completed'))
        expect(config.conversion).toBe(true)
        expect(config.exchangeRate).toBe(false)
    })

    it('pending: the estimate and the rate are two rows that say different things', () => {
        const config = renderConfig(eurDeposit('pending'))
        expect(config.conversion).toBe(true)
        expect(config.exchangeRate).toBe(true)
    })

    it('refunded or returned after settling: the money did convert, so one Converted row', () => {
        expect(renderConfig(eurDeposit('refunded')).exchangeRate).toBe(false)
        const returnedWithdraw = withDrawer(
            {
                status: 'failed',
                direction: 'bank_withdraw',
                amount: 24.32,
                currency: { code: 'EUR', amount: '21.33' },
            },
            { kind: 'OFFRAMP', receipt: { exchange_rate: '0.8769' }, wasReturned: true }
        )
        const config = renderConfig(returnedWithdraw)
        expect(config.conversion).toBe(true)
        expect(config.exchangeRate).toBe(false)
    })

    it('cancelled: neither', () => {
        const config = renderConfig(eurDeposit('cancelled'))
        expect(config.conversion).toBe(false)
        expect(config.exchangeRate).toBe(false)
    })
})

describe('fee rows — one charge, one row', () => {
    const withFees = (fee: number) =>
        withDrawer(
            {
                status: 'completed',
                sourceView: 'status',
                fee,
                networkFeeDetails: { state: 'charged', amountDisplay: '$0.05' },
            },
            { kind: 'CRYPTO_WITHDRAW' }
        )

    it('drops Fee when Network fee prints the same number', () => {
        const config = renderConfig(withFees(0.05))
        expect(config.networkFee).toBe(true)
        expect(config.fee).toBe(false)
    })

    it('keeps both when they are different charges', () => {
        const config = renderConfig(withFees(0.5))
        expect(config.networkFee).toBe(true)
        expect(config.fee).toBe(true)
    })

    it('a sponsored network fee does not hide the Fee row', () => {
        const config = renderConfig(
            withDrawer(
                { status: 'completed', sourceView: 'status', fee: 0, networkFeeDetails: { state: 'sponsored' } },
                { kind: 'CRYPTO_WITHDRAW' }
            )
        )
        expect(config.networkFee).toBe(true)
        expect(config.fee).toBe(true)
    })
})

describe('network fee rows (TASK-23487)', () => {
    const withdraw = (
        sourceView: 'status' | 'history',
        status: string,
        networkFeeDetails: Record<string, unknown> | undefined,
        recipientReceivesUsd?: number
    ) =>
        withDrawer(
            { status, sourceView, fee: undefined, networkFeeDetails, recipientReceivesUsd },
            { kind: 'CRYPTO_WITHDRAW' }
        )
    const charged = { state: 'charged', amountDisplay: '$1.43' }

    it('Activity shows a charged fee and what the recipient received', () => {
        const config = renderConfig(withdraw('history', 'completed', charged, 63.07))
        expect(config.networkFee).toBe(true)
        expect(config.recipientReceives).toBe(true)
    })

    it('Activity shows a pending fee', () => {
        const config = renderConfig(withdraw('history', 'completed', { state: 'pending' }))
        expect(config.networkFee).toBe(true)
        expect(config.recipientReceives).toBe(false)
    })

    it('Activity leaves out a sponsored fee; the success screen says it', () => {
        expect(renderConfig(withdraw('history', 'completed', { state: 'sponsored' })).networkFee).toBe(false)
        expect(renderConfig(withdraw('status', 'completed', { state: 'sponsored' })).networkFee).toBe(true)
    })

    it.each(['failed', 'cancelled', 'refunded'])('a %s withdrawal shows neither row', (status) => {
        const config = renderConfig(withdraw('history', status, charged, 63.07))
        expect(config.networkFee).toBe(false)
        expect(config.recipientReceives).toBe(false)
    })

    it('Recipient receives shows only beside a charged fee', () => {
        expect(renderConfig(withdraw('status', 'completed', { state: 'pending' }, 63.07)).recipientReceives).toBe(false)
        expect(renderConfig(withdraw('status', 'completed', { state: 'sponsored' }, 63.07)).recipientReceives).toBe(
            false
        )
        expect(renderConfig(withdraw('status', 'completed', charged)).recipientReceives).toBe(false)
        expect(renderConfig(withdraw('status', 'completed', charged, 63.07)).recipientReceives).toBe(true)
    })

    it('no fee details, no fee rows', () => {
        const config = renderConfig(withdraw('status', 'completed', undefined))
        expect(config.networkFee).toBe(false)
        expect(config.recipientReceives).toBe(false)
    })
})

describe("From row (deposits into the user's bank details)", () => {
    const vaDeposit = (payerName?: string) =>
        withDrawer(
            { status: 'completed', direction: 'bank_deposit' },
            { kind: 'ONRAMP', isDepositAccountDeposit: true, payerName }
        )

    it('shows for the owner, with or without a payer name', () => {
        expect(renderConfig(vaDeposit('Ana Pérez')).from).toBe(true)
        expect(renderConfig(vaDeposit()).from).toBe(true)
    })

    it('never shows on a public receipt — the payer name is for the owner', () => {
        expect(renderConfig(vaDeposit('Ana Pérez'), true).from).toBe(false)
    })

    it("does not show on the user's own one-off bank deposit", () => {
        const ownDeposit = withDrawer({ status: 'completed', direction: 'bank_deposit' }, { kind: 'ONRAMP' })
        expect(renderConfig(ownDeposit).from).toBe(false)
    })
})

describe('useReceiptViewModel — provider', () => {
    const bridgeOfframp = withDrawer(
        { direction: 'bank_withdraw' },
        { kind: 'OFFRAMP', provider: 'BRIDGE', bridgeFlow: 'OFFRAMP' }
    )
    // the claimer may not be the bridge customer, so their residence says nothing
    const bridgeSendLinkClaim = withDrawer(
        { direction: 'bank_withdraw' },
        { kind: 'OFFRAMP', provider: 'BRIDGE', bridgeFlow: 'BANK_SEND_LINK_CLAIM' }
    )
    const providerOf = (tx: TransactionDetails, isPublic: boolean) =>
        renderHook(() => useReceiptViewModel(tx, { isPublic, surface: isPublic ? 'page' : 'drawer' })).result.current
            .providerId

    afterEach(() => {
        mockResidence = undefined
    })

    test("the owner's in-app receipt names the bridge entity for their residence", () => {
        mockResidence = 'US'
        expect(providerOf(bridgeOfframp, false)).toBe('bridge-us')
    })

    test('a send-link claim names the bridge brand only', () => {
        mockResidence = 'US'
        expect(providerOf(bridgeSendLinkClaim, false)).toBe('bridge')
    })

    test("the public receipt never uses the viewer's residence", () => {
        mockResidence = 'US'
        expect(providerOf(bridgeOfframp, true)).toBe('bridge')
    })

    test('a peanut-only send names no provider', () => {
        expect(providerOf(baseTx, false)).toBeNull()
    })
})

/**
 * The on-chain hash leaves the drawer (TASK-24141): the drawer is the short
 * first view, and the full receipt (the receipt pages and the PDF) carries
 * the Transaction ID.
 */
describe('Transaction ID row (TASK-24141)', () => {
    const completedSend = withDrawer({ status: 'completed' }, { kind: 'DIRECT_TRANSFER' })

    test('the drawer never shows it', () => {
        expect(renderConfig(completedSend, false, 'drawer').txId).toBe(false)
    })

    test('the in-app receipt page shows it', () => {
        expect(renderConfig(completedSend, false, 'page').txId).toBe(true)
    })

    test('the public receipt page shows it', () => {
        expect(renderConfig(completedSend, true, 'page').txId).toBe(true)
    })

    test('a page shows no row when there is no hash', () => {
        expect(renderConfig(withDrawer({ status: 'completed', txHash: undefined }, {}), false, 'page').txId).toBe(false)
    })
})

describe('a crypto withdrawal drawer leads with the Transaction ID', () => {
    const withdrawal = (overrides: Record<string, unknown> = {}, drawer: Record<string, unknown> = {}) =>
        withDrawer(
            {
                direction: 'withdraw',
                status: 'completed',
                explorerUrl: 'https://arbiscan.io/tx/0xtxhash',
                bankAccountDetails: { identifier: '0x9e5b1f0c4a7d3286be1f05c9a2d4783e6b0faec9', type: 'address' },
                ...overrides,
            },
            { kind: 'CRYPTO_WITHDRAW', ...drawer }
        )
    const rowsOf = (tx: TransactionDetails, surface: ReceiptSurface = 'drawer') => {
        const { leadsWithTxId, rowVisibilityConfig } = renderHook(() =>
            useReceiptViewModel(tx, { isPublic: false, surface })
        ).result.current
        return { leadsWithTxId, txId: rowVisibilityConfig.txId, address: rowVisibilityConfig.bankAccountDetails }
    }

    test('the sender sees the Transaction ID in place of the address', () => {
        expect(rowsOf(withdrawal())).toEqual({ leadsWithTxId: true, txId: true, address: false })
    })

    test.each([
        ['no hash yet', { status: 'pending', txHash: undefined, explorerUrl: undefined }],
        ['a hash with no explorer link', { explorerUrl: undefined }],
        ['on its way, with the source hash only', { status: 'pending' }],
        ['failed after the source transaction', { status: 'failed' }],
    ])('%s: the address stays', (_label, overrides) => {
        expect(rowsOf(withdrawal(overrides))).toEqual({ leadsWithTxId: false, txId: false, address: true })
    })

    test('the full receipt page keeps both rows in their places', () => {
        expect(rowsOf(withdrawal(), 'page')).toEqual({ leadsWithTxId: false, txId: true, address: true })
    })

    test.each([
        ['a deposit', { kind: 'CRYPTO_DEPOSIT', originalUserRole: EHistoryUserRole.RECIPIENT }],
        ['a withdrawal seen by the Peanut user who got it', { originalUserRole: EHistoryUserRole.RECIPIENT }],
        ['a bank withdrawal', { kind: 'OFFRAMP' }],
    ])('%s does not change', (_label, drawer) => {
        expect(rowsOf(withdrawal({}, drawer))).toEqual({ leadsWithTxId: false, txId: false, address: true })
    })
})

// TASK-25651: one row config for the Pix payout receipt, in the drawer and on the shared page
describe('Pix payout rows (TASK-25651)', () => {
    const E2E = 'E18236120202611061000Fx0Peanut01'
    const pixPayout = (overrides: Record<string, unknown> = {}, tx: Record<string, unknown> = {}) =>
        withDrawer(
            {
                direction: 'send',
                status: 'completed',
                createdAt: '2026-11-06T10:00:00.000Z',
                completedAt: '2026-11-06T10:03:00.000Z',
                currency: { amount: '100.00', code: 'BRL' },
                bankAccountDetails: { identifier: '11144477735', type: 'BANK_PIX' },
                ...tx,
            },
            {
                kind: 'OFFRAMP',
                provider: 'AVENIA',
                isPix: true,
                senderName: 'Demo User',
                pixPayout: {
                    pixKey: '11144477735',
                    holderName: 'BRUNO LIMA',
                    bankName: 'Nubank',
                    ownAccount: false,
                    endToEndId: E2E,
                    ...overrides,
                },
            }
        )
    const vmOf = (tx: TransactionDetails, isPublic: boolean) =>
        renderHook(() => useReceiptViewModel(tx, { isPublic, surface: isPublic ? 'page' : 'drawer' })).result.current

    beforeEach(() => {
        mockUser = { username: 'demo', fullName: 'Demo User', showFullName: false }
    })
    afterEach(() => {
        mockUser = undefined
    })

    test("the owner's drawer names the sender from the profile, Show full name off", () => {
        const vm = vmOf(pixPayout(), false)
        expect(vm.pixPayoutRows).toEqual({ from: 'demo', to: 'Bruno Lima', bank: 'Nubank', endToEndId: E2E })
        expect(vm.rowVisibilityConfig).toEqual(
            expect.objectContaining({ from: true, to: true, bank: true, pixTransactionId: true })
        )
        expect(vm.accountCopyable).toBe(true)
    })

    test('the owner with Show full name on reads the full name', () => {
        mockUser = { username: 'demo', fullName: 'Demo User', showFullName: true }
        expect(vmOf(pixPayout(), false).pixPayoutRows?.from).toBe('Demo User')
    })

    test('the shared page names the sender as the API sent it and copies no key', () => {
        const vm = vmOf(pixPayout({ pixKey: '***.444.777-**' }), true)
        expect(vm.pixPayoutRows?.from).toBe('Demo User')
        expect(vm.pixPayoutRows?.to).toBe('Bruno Lima')
        expect(vm.accountCopyable).toBe(false)
    })

    test("a withdrawal to the user's own key shows the Pix key holder name in To", () => {
        const owner = vmOf(pixPayout({ ownAccount: true, holderName: 'DEMO LEGAL NAME' }), false)
        expect(owner.pixPayoutRows?.from).toBe('demo')
        expect(owner.pixPayoutRows?.to).toBe('Demo Legal Name')
        const shared = vmOf(
            withDrawer(
                {},
                {
                    ...pixPayout().extraDataForDrawer,
                    senderName: 'demo',
                    pixPayout: {
                        pixKey: '***.444.777-**',
                        holderName: 'DEMO LEGAL NAME',
                        bankName: 'Nubank',
                        ownAccount: true,
                        endToEndId: E2E,
                    },
                }
            ),
            true
        )
        expect(shared.pixPayoutRows?.to).toBe('Demo Legal Name')
    })

    test('a withdrawal with no holder name has no To row', () => {
        const vm = vmOf(pixPayout({ ownAccount: null, holderName: null }), false)
        expect(vm.pixPayoutRows?.to).toBeUndefined()
        expect(vm.rowVisibilityConfig.to).toBe(false)
    })

    // Chip, ui#4463: a lookup can name no holder; a send to another person's key never names the sender
    test("a send to another person's key with no holder name has no To row", () => {
        const vm = vmOf(pixPayout({ ownAccount: false, holderName: null }), true)
        expect(vm.pixPayoutRows?.to).toBeUndefined()
        expect(vm.rowVisibilityConfig.to).toBe(false)
    })

    test('a QR payment names the merchant in To', () => {
        const vm = vmOf(
            pixPayout(
                { pixKey: null, holderName: 'PADARIA PAO DOURADO LTDA', bankName: 'Banco do Brasil', ownAccount: null },
                { direction: 'qr_payment', bankAccountDetails: undefined }
            ),
            false
        )
        expect(vm.pixPayoutRows?.to).toBe('Padaria Pao Dourado Ltda')
        expect(vm.rowVisibilityConfig.bankAccountDetails).toBe(false)
    })

    test('a payout still on its way has no Pix transaction ID', () => {
        const config = vmOf(
            pixPayout({ endToEndId: null }, { status: 'pending', completedAt: undefined }),
            false
        ).rowVisibilityConfig
        expect(config.pixTransactionId).toBe(false)
    })

    test('one date: the settlement once paid, Created while pending (D1)', () => {
        const paid = vmOf(pixPayout(), false).rowVisibilityConfig
        expect([paid.createdAt, paid.statusDate]).toEqual([false, true])
        const pending = vmOf(pixPayout({}, { status: 'pending', completedAt: undefined }), false).rowVisibilityConfig
        expect([pending.createdAt, pending.statusDate]).toEqual([true, false])
    })

    test('a Manteca Pix payout gets the one date and keeps its rows', () => {
        const manteca = withDrawer(
            {
                direction: 'bank_withdraw',
                status: 'completed',
                createdAt: '2026-11-06T10:00:00.000Z',
                completedAt: '2026-11-06T10:03:00.000Z',
                bankAccountDetails: { identifier: '•••• 8909', type: 'BANK_PIX' },
            },
            { kind: 'OFFRAMP', provider: 'MANTECA', isPix: true }
        )
        const vm = vmOf(manteca, true)
        expect(vm.pixPayoutRows).toBeNull()
        expect(vm.rowVisibilityConfig).toEqual(
            expect.objectContaining({ from: false, to: false, bank: false, pixTransactionId: false, createdAt: false })
        )
    })
})
