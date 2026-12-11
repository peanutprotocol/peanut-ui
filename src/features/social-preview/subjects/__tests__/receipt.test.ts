/** @jest-environment node */
import { getHistoryEntry } from '@/app/actions/history'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import { loadReceiptSubject } from '../receipt'

// The receipt page's own data path is mocked: the read and the drawer mapper (covered by their own
// tests). The headline-amount rule runs for real.
jest.mock('@/app/actions/history', () => ({ getHistoryEntry: jest.fn() }))
jest.mock('@/components/TransactionDetails/transactionTransformer', () => ({
    mapTransactionDataForDrawer: jest.fn(),
}))
// The registry/history.utils graph reaches @/app/actions/clients, whose module-scope transport pings
// every Arbitrum RPC on import; cut both edges, as the receipt PDF route test does.
jest.mock('@/app/actions/currency', () => ({ getCachedCurrencyPrice: jest.fn() }))
jest.mock('@/app/actions/clients', () => ({ getPublicClient: jest.fn(), PUBLIC_CLIENTS_BY_CHAIN: {} }))

const mockRead = getHistoryEntry as jest.Mock
const mockMap = mapTransactionDataForDrawer as jest.Mock

const MARIA = '0x1111111111111111111111111111111111111111'
const KONRAD = '0x2222222222222222222222222222222222222222'
// GET /history/:entryId?kind=DIRECT_TRANSFER as a public read answers it: both wallets named
const ENTRY = {
    uuid: 'entry-1',
    type: 'TRANSACTION_INTENT',
    status: 'COMPLETED',
    amount: '25',
    timestamp: '2026-12-08T14:05:00.000Z',
    tokenSymbol: 'USDC',
    userRole: 'NONE',
    extraData: { kind: 'DIRECT_TRANSFER' },
    senderAccount: { identifier: MARIA, type: 'peanut-wallet', isUser: true, username: 'maria' },
    recipientAccount: { identifier: KONRAD, type: 'peanut-wallet', isUser: true, username: 'konrad' },
}
const DETAILS = {
    status: 'completed',
    amount: 25,
    tokenSymbol: 'USDC',
    date: new Date('2026-12-08T14:05:00.000Z'),
    extraDataForDrawer: { kind: 'DIRECT_TRANSFER' },
}

const load = () => loadReceiptSubject({ entryId: 'entry-1', kind: 'DIRECT_TRANSFER' })

describe('loadReceiptSubject', () => {
    beforeEach(() => {
        jest.useRealTimers()
        mockRead.mockReset()
        mockMap.mockReset()
        mockMap.mockReturnValue({ transactionDetails: DETAILS })
    })

    it('reads the receipt without the viewer’s cookie and keeps the payer’s language', async () => {
        mockRead.mockResolvedValue({ ...ENTRY, initiatorLocale: 'es-AR' })

        expect(await load()).toEqual({
            kind: 'receipt',
            verb: 'send',
            status: 'done',
            from: { name: 'maria', address: MARIA },
            to: { name: 'konrad', address: KONRAD },
            amount: { amount: '25', currency: 'USD' },
            date: '2026-12-08T14:05:00.000Z',
            initiatorLocale: 'es-AR',
        })
        expect(mockRead).toHaveBeenCalledWith('entry-1', 'DIRECT_TRANSFER', undefined)
    })

    it('reads an API without initiatorLocale (before peanut-api-ts#2550) as no language', async () => {
        mockRead.mockResolvedValue(ENTRY)
        expect(await load()).toMatchObject({ initiatorLocale: null })
    })

    it.each([
        ['P2P_SEND', 'send'],
        ['P2P_REQUEST_FULFILL', 'request_payment'],
        ['QR_PAY', 'qr_payment'],
        ['CRYPTO_WITHDRAW', 'other'],
        ['OFFRAMP', 'other'],
        ['SEND_LINK', 'other'],
    ])('maps the kind %s to the verb %s', async (kind, verb) => {
        mockRead.mockResolvedValue({ ...ENTRY, extraData: { kind } })
        expect(await load()).toMatchObject({ verb })
    })

    it.each([
        ['completed', 'done'],
        ['pending', 'pending'],
        ['processing', 'pending'],
        ['failed', 'failed'],
        ['cancelled', 'failed'],
        ['refunded', 'failed'],
    ])('maps the receipt status %s to %s', async (status, cardStatus) => {
        mockRead.mockResolvedValue(ENTRY)
        mockMap.mockReturnValue({ transactionDetails: { ...DETAILS, status } })
        expect(await load()).toMatchObject({ status: cardStatus })
    })

    describe('a QR payment’s payee, named as the receipt page names it', () => {
        const { mapTransactionDataForDrawer: realMap } = jest.requireActual(
            '@/components/TransactionDetails/transactionTransformer'
        )
        const qrEntry = (recipientAccount: Record<string, unknown>) => ({
            ...ENTRY,
            extraData: { kind: 'QR_PAY' },
            recipientAccount: { type: 'BANK_CBU', isUser: false, ...recipientAccount },
        })
        beforeEach(() => mockMap.mockImplementation(realMap))

        it('is the merchant the API sends as the identifier', async () => {
            mockRead.mockResolvedValue(qrEntry({ identifier: 'Café Tortoni' }))
            expect(await load()).toMatchObject({ to: { name: 'Café Tortoni' } })
        })

        it('is the owner of a looked-up Pix key, never the key itself', async () => {
            mockRead.mockResolvedValue(qrEntry({ identifier: '12345678900', fullName: 'Bruno Lima' }))
            const subject = await load()
            expect(subject).toMatchObject({ to: { name: 'Bruno Lima' } })
            expect(JSON.stringify(subject)).not.toContain('12345678900')
        })

        it('is nobody when the API names no merchant, so the card is the site default', async () => {
            mockRead.mockResolvedValue(qrEntry({ identifier: '' }))
            expect(await load()).toMatchObject({ to: undefined })
        })
    })

    it('leads a Pix payout with the reais the payee got, as the receipt page does', async () => {
        mockRead.mockResolvedValue({ ...ENTRY, extraData: { kind: 'QR_PAY' } })
        mockMap.mockReturnValue({
            transactionDetails: {
                ...DETAILS,
                amount: -98.4,
                currency: { amount: '503.5', code: 'BRL' },
                extraDataForDrawer: { kind: 'QR_PAY', isPix: true },
            },
        })
        expect(await load()).toMatchObject({ amount: { amount: '503.5', currency: 'BRL' } })
    })

    it('gives a token that is no USD stablecoin no amount', async () => {
        mockRead.mockResolvedValue(ENTRY)
        mockMap.mockReturnValue({ transactionDetails: { ...DETAILS, amount: 0.5, tokenSymbol: 'ETH' } })
        expect(await load()).toMatchObject({ amount: undefined })
    })

    it('keeps no name for a payer without an account, only an address', async () => {
        mockRead.mockResolvedValue({
            ...ENTRY,
            senderAccount: { identifier: MARIA, type: 'address', isUser: false },
        })
        expect(await load()).toMatchObject({ from: { name: undefined, address: MARIA } })
    })

    it('is unreadable when the receipt is unknown, the read fails, or the mapper throws', async () => {
        mockRead.mockResolvedValueOnce(null)
        expect(await load()).toEqual({ kind: 'unreadable' })

        mockRead.mockRejectedValueOnce(new Error('Failed to fetch history entry: Bad Gateway'))
        expect(await load()).toEqual({ kind: 'unreadable' })

        mockRead.mockResolvedValueOnce(ENTRY)
        mockMap.mockImplementationOnce(() => {
            throw new Error('unknown kind')
        })
        expect(await load()).toEqual({ kind: 'unreadable' })
    })

    it('gives up after 3 s, so a slow API cannot hold the page', async () => {
        jest.useFakeTimers()
        mockRead.mockReturnValue(new Promise(() => {}))
        const subject = load()
        await jest.advanceTimersByTimeAsync(3000)
        expect(await subject).toEqual({ kind: 'unreadable' })
    })
})
