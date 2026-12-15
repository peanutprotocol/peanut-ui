// The PDF's data model is derived from the same TransactionDetails view model
// the receipt page renders — these tests pin which rows a given transaction
// produces, with an identity-ish translator so assertions read as catalog keys.
import { buildReceiptPdfModel, type PdfTranslate } from '../receipt-pdf-model'
import { EHistoryUserRole } from '@/utils/history.utils'
import type { TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { createTranslator } from 'next-intl'
import { APP_LOCALES, type AppLocale } from '@/i18n/app/config'
import { loadMessages } from '@/i18n/app/messages'

jest.mock('@/assets', () => ({}))
jest.mock('@/assets/payment-apps', () => ({ MERCADO_PAGO: '', PIX: '' }))

const t: PdfTranslate = (key, values) => (values ? `${key}:${JSON.stringify(values)}` : key)

const baseTx = {
    id: 'a3f5c250-1234-4abc-8def-9012aa34bb56',
    direction: 'bank_withdraw',
    userName: 'kkonrad',
    fullName: '',
    amount: 125.5,
    initials: 'KK',
    status: 'completed',
    date: '2026-08-20T14:05:00.000Z',
    createdAt: '2026-08-20T14:05:00.000Z',
    completedAt: '2026-08-20T15:22:00.000Z',
    fee: 0.5,
    txHash: '0x74a9c1e9c1f5f3ab8a7e2ac5c250aabb',
    totalAmountCollected: 0,
    extraDataForDrawer: {
        originalType: 'TRANSACTION_INTENT',
        originalUserRole: EHistoryUserRole.SENDER,
        kind: 'OFFRAMP',
        transactionCardType: 'bank_withdraw',
    },
} as unknown as TransactionDetails

const withOverrides = (overrides: Record<string, unknown>, drawerOverrides: Record<string, unknown> = {}) =>
    ({
        ...baseTx,
        ...overrides,
        extraDataForDrawer: { ...(baseTx.extraDataForDrawer as Record<string, unknown>), ...drawerOverrides },
    }) as unknown as TransactionDetails

const labels = (model: ReturnType<typeof buildReceiptPdfModel>) => model.rows.map((r) => r.label)
const row = (model: ReturnType<typeof buildReceiptPdfModel>, label: string) =>
    model.rows.find((r) => r.label === label)?.value

// No receipt prints the intent id as a "Transfer ID" (Aleks, 2026-12-03, TASK-25651): it replaced
// the TASK-24141 ruling that kept it on bank payouts.
describe('buildReceiptPdfModel — no Transfer ID row', () => {
    test.each([
        ['a bank withdrawal', withOverrides({})],
        ['a Pix payout to another person', withOverrides({ direction: 'send' }, { provider: 'AVENIA' })],
        ['a Manteca withdrawal', withOverrides({}, { provider: 'MANTECA' })],
        ['a bank send-link claim', withOverrides({ direction: 'send' }, { bridgeFlow: 'BANK_SEND_LINK_CLAIM' })],
    ])('prints no intent id on %s', (_case, transaction) => {
        const model = buildReceiptPdfModel(transaction, t, 'en')
        expect(model.rows.map((r) => r.value)).not.toContain(baseTx.id)
    })
})

describe('buildReceiptPdfModel — completed bank withdraw', () => {
    const model = buildReceiptPdfModel(baseTx, t, 'en')

    // The filename lands in a quoted Content-Disposition header, and ids are
    // arbitrary backend strings — a quote would inject header tokens and a
    // CR/LF would make the Headers constructor throw (a 500 per receipt).
    test('sanitizes the download filename', () => {
        const nasty = { ...baseTx, id: 'ab"cd\r\nX-Injected: 1' }
        const m = buildReceiptPdfModel(nasty, t, 'en')
        expect(m.fileName).toBe('peanut-receipt-abcdX-Injected1.pdf')
        expect(m.fileName).not.toMatch(/["\r\n]/)
    })

    // Manteca synthetic ids are case-sensitive lookup keys: an id that was
    // uppercased could not be used to find the entry it belongs to.
    test('keeps a mixed-case receipt id verbatim', () => {
        const mixed = { ...baseTx, id: 'MaNtEcA-Qr-7f3B-AbCd' }
        const m = buildReceiptPdfModel(mixed, t, 'en')
        expect(m.fileName).toBe('peanut-receipt-MaNtEcA-Qr-7f3B-AbCd.pdf')
    })

    test('carries the official-document header and footer facts', () => {
        expect(model.title).toBe('transaction.officialReceipt.pdf.title')
        expect(model.issuedBy).toBe('transaction.officialReceipt.pdf.issuedBy')
        expect(model.companyName).toBe('Squirrel Labs Ltd')
        expect(model.companyAddressLines).toEqual([
            'Office One',
            '1 Coldbath Square',
            'Farringdon, London, EC1R 5HL, UK',
        ])
        expect(model.site).toBe('peanut.me')
        expect(model.fileName).toBe(`peanut-receipt-${baseTx.id}.pdf`)
    })

    test('renders amount, status, and the core rows', () => {
        // formatBankAmount, like the page: cents shown, no .00 on a round amount
        // signed like the screen: a bank withdraw is money leaving
        expect(model.amountDisplay).toBe('-$125.50')
        expect(model.rows[0]).toEqual({
            label: 'transaction.officialReceipt.pdf.date',
            value: expect.stringContaining('2026'),
        })
        expect(row(model, 'transaction.officialReceipt.pdf.type')).toBe('transaction.type.bank_withdraw')
        expect(row(model, 'transaction.officialReceipt.pdf.status')).toBe('common.status.completed')
        expect(row(model, 'transaction.rows.to')).toBe('kkonrad')
        expect(row(model, 'transaction.rows.fee')).toBe('$0.50')
        expect(row(model, 'transaction.rows.txId')).toBe(baseTx.txHash)
        expect(labels(model).at(-1)).toBe('transaction.rows.txId')
        expect(labels(model)).not.toContain('transaction.rows.pointsEarned')
    })

    test('names the US dollar in the Chinese headline and fee', () => {
        const receipt = buildReceiptPdfModel(baseTx, t, 'zh-Hans')
        expect(receipt.amountDisplay).toBe('-US$125.50')
        expect(row(receipt, 'transaction.rows.fee')).toBe('US$0.50')
    })

    test('completed OFFRAMP uses one Date field at the top', () => {
        expect(row(model, 'transaction.officialReceipt.pdf.date')).toContain('2026')
        expect(labels(model)).not.toContain('transaction.rows.completed')
        expect(labels(model)).not.toContain('transaction.rows.created')
    })
})

describe('buildReceiptPdfModel — variants', () => {
    test('pending entry uses its creation timestamp for the Date field', () => {
        const model = buildReceiptPdfModel(
            withOverrides({ status: 'pending', completedAt: undefined, txHash: undefined }),
            t,
            'en'
        )
        expect(row(model, 'transaction.officialReceipt.pdf.date')).toContain('2026')
        expect(labels(model)).not.toContain('transaction.rows.created')
        expect(labels(model)).not.toContain('transaction.rows.completed')
        expect(labels(model)).not.toContain('transaction.rows.txId')
    })

    test('recipient-side entry labels the counterparty as From', () => {
        const model = buildReceiptPdfModel(withOverrides({}, { originalUserRole: EHistoryUserRole.RECIPIENT }), t, 'en')
        expect(row(model, 'transaction.officialReceipt.pdf.from')).toBe('kkonrad')
    })

    test('FE-generated labels localize via nameKey with params', () => {
        const model = buildReceiptPdfModel(
            withOverrides({ nameKey: 'name.bankAccount', nameParams: { last4: '1332' } }),
            t,
            'en'
        )
        expect(row(model, 'transaction.rows.to')).toBe('transaction.name.bankAccount:{"last4":"1332"}')
    })

    test('non-USD fiat leg renders converted amount and the FX rate row', () => {
        const model = buildReceiptPdfModel(
            withOverrides({ currency: { amount: '113250.75', code: 'ARS' } }, { receipt: { exchange_rate: '902.4' } }),
            t,
            'en'
        )
        expect(model.convertedAmountDisplay).toBe('ARS 113,250.75')
        expect(row(model, 'common.exchangeRate')).toBe('1 USD = ARS 902.40')
    })

    // TASK-24967: a settled Avenia entry's rate holds the variable fees; the flat fee is its own row
    test('a settled Avenia Pix entry prints its rate and the flat fee as the Provider fee row', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                { currency: { amount: '20.00', code: 'BRL' } },
                { receipt: { exchange_rate: '5.796567' }, providerFeeBrl: '0.75' }
            ),
            t,
            'en'
        )
        expect(row(model, 'common.exchangeRate')).toBe('1 USD = BRL 5.80')
        expect(row(model, 'pix.withdraw.fee')).toBe('R$0.75')
    })

    test('no Provider fee row on an entry that names no fee', () => {
        const model = buildReceiptPdfModel(
            withOverrides({ currency: { amount: '113250.75', code: 'ARS' } }, { receipt: { exchange_rate: '902.4' } }),
            t,
            'en'
        )
        expect(labels(model)).not.toContain('pix.withdraw.fee')
    })

    test('bank account identifiers are always masked — the PDF is shareable', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                {
                    bankAccountDetails: { identifier: 'ES9121000418450200051332', type: 'BANK_IBAN' },
                    currency: { amount: '113250.75', code: 'ARS' },
                },
                { receipt: { exchange_rate: '902.4' } }
            ),
            t,
            'en'
        )
        const value = row(model, 'IBAN')
        expect(value).toBeDefined()
        expect(value).not.toBe('ES9121000418450200051332')
        expect(value).toContain('1332')
        // who, then money, then trace (receipt-rows ruling)
        expect(labels(model).slice(-4)).toEqual([
            'IBAN',
            'common.exchangeRate',
            'transaction.rows.fee',
            'transaction.rows.txId',
        ])
    })

    test('prints no receipt-reference row — the file name and URL identify the receipt', () => {
        const card = buildReceiptPdfModel(
            withOverrides({ direction: 'card', txHash: undefined }, { transactionCardType: 'card_payment' }),
            t,
            'en'
        )
        const cancelled = buildReceiptPdfModel(withOverrides({ status: 'cancelled' }), t, 'en')
        for (const model of [card, cancelled]) {
            expect(labels(model).some((label) => label.includes('reference'))).toBe(false)
        }
        expect(card.fileName).toBe(`peanut-receipt-${baseTx.id}.pdf`)
    })

    test('the converted amount reads as an estimate until the entry settles', () => {
        const fx = { currency: { amount: '21.33', code: 'EUR' } }
        const pending = buildReceiptPdfModel(withOverrides({ ...fx, status: 'pending' }), t, 'en')
        const settled = buildReceiptPdfModel(withOverrides(fx), t, 'en')
        const cancelled = buildReceiptPdfModel(withOverrides({ ...fx, status: 'cancelled' }), t, 'en')
        expect(pending.convertedAmountDisplay).toBe('≈ EUR 21.33')
        expect(settled.convertedAmountDisplay).toBe('EUR 21.33')
        expect(cancelled.convertedAmountDisplay).toBeUndefined()
        // refunded, or returned after settling: the money did convert
        const refunded = buildReceiptPdfModel(withOverrides({ ...fx, status: 'refunded' }), t, 'en')
        const returned = buildReceiptPdfModel(
            withOverrides({ ...fx, status: 'failed' }, { wasReturned: true }),
            t,
            'en'
        )
        expect(refunded.convertedAmountDisplay).toBe('EUR 21.33')
        expect(returned.convertedAmountDisplay).toBe('EUR 21.33')
    })

    test('cancelled entries drop fee/bank/transfer rows but keep the Date field', () => {
        const model = buildReceiptPdfModel(
            withOverrides({
                status: 'cancelled',
                cancelledDate: '2026-08-21T09:00:00.000Z',
                completedAt: undefined,
                bankAccountDetails: { identifier: 'ES9121000418450200051332', type: 'BANK_IBAN' },
            }),
            t,
            'en'
        )
        expect(row(model, 'transaction.officialReceipt.pdf.date')).toContain('2026')
        expect(labels(model)).not.toContain('transaction.rows.cancelled')
        expect(labels(model)).not.toContain('transaction.rows.fee')
        expect(labels(model)).not.toContain('transaction.rows.transferId')
        expect(labels(model)).not.toContain('IBAN')
    })

    test('an Argentine withdrawal labels its destination Account (TASK-23266)', () => {
        const model = buildReceiptPdfModel(
            withOverrides({ bankAccountDetails: { identifier: 'example.alias.mp', type: 'BANK_CBU' } }),
            t,
            'en'
        )
        expect(labels(model)).toContain('setupRedesign.accounts.account')
        expect(labels(model)).not.toContain('transaction.rows.accountNumber')
    })

    test('memo renders as the comment row, memoKey preferred over raw memo', () => {
        const withMemo = buildReceiptPdfModel(withOverrides({ memo: 'invoice #42' }), t, 'en')
        expect(row(withMemo, 'common.comment')).toBe('invoice #42')

        const withKey = buildReceiptPdfModel(withOverrides({ memo: 'x', memoKey: 'memoTestDeposit' }), t, 'en')
        expect(row(withKey, 'common.comment')).toBe('transaction.memoTestDeposit')
    })

    test('goal-less request pot renders the collected total, not its zero goal', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                {
                    amount: 0,
                    isRequestPotLink: true,
                    totalAmountCollected: 47.25,
                    status: 'closed',
                },
                { kind: 'P2P_REQUEST_FULFILL' }
            ),
            t,
            'en'
        )

        expect(model.amountDisplay).toBe('$47.25')
    })

    test('goal-set request pot renders the collected total, not its requested goal', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                {
                    amount: 100,
                    isRequestPotLink: true,
                    totalAmountCollected: 40,
                    status: 'closed',
                },
                { kind: 'P2P_REQUEST_FULFILL' }
            ),
            t,
            'en'
        )

        expect(model.amountDisplay).toBe('$40')
    })

    test('claimed send link uses its claim timestamp as Date', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                {
                    direction: 'send',
                    completedAt: '2026-08-20T15:22:00.000Z',
                    claimedAt: '2026-08-22T09:30:00.000Z',
                },
                { kind: 'SEND_LINK' }
            ),
            t,
            'en'
        )

        expect(row(model, 'transaction.officialReceipt.pdf.date')).toContain('August 22, 2026')
    })

    test('closed request pot uses its closure timestamp as Date', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                {
                    amount: 100,
                    isRequestPotLink: true,
                    totalAmountCollected: 40,
                    status: 'closed',
                    cancelledDate: '2026-08-23T17:45:00.000Z',
                },
                { kind: 'P2P_REQUEST_FULFILL' }
            ),
            t,
            'en'
        )

        expect(row(model, 'transaction.officialReceipt.pdf.date')).toContain('August 23, 2026')
    })

    // The screen hides the row when the shared rule yields no date, so the
    // document leaves it out too rather than printing a dash at a reader.
    test('an unreadable issuance date drops the row instead of printing a dash', () => {
        const model = buildReceiptPdfModel(
            withOverrides({ status: 'pending', createdAt: 'not-a-date', completedAt: undefined, date: 'not-a-date' }),
            t,
            'en'
        )
        expect(labels(model)).not.toContain('transaction.officialReceipt.pdf.date')
    })

    // A refund and a spend of the same value printed an identical headline.
    test('the headline carries the direction sign', () => {
        const sent = buildReceiptPdfModel(withOverrides({ direction: 'send', amount: 12.5 }), t, 'en')
        const received = buildReceiptPdfModel(withOverrides({ direction: 'receive', amount: 12.5 }), t, 'en')

        expect(sent.amountDisplay).toBe('-$12.50')
        expect(received.amountDisplay).toBe('+$12.50')
    })

    // A pot reports what it collected, and a collected total has no direction.
    test('a request pot headline carries no sign', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                { amount: 100, isRequestPotLink: true, totalAmountCollected: 40, status: 'closed' },
                { kind: 'P2P_REQUEST_FULFILL' }
            ),
            t,
            'en'
        )

        expect(model.amountDisplay).toBe('$40')
    })
})

describe('buildReceiptPdfModel — crypto withdrawal network fee (TASK-23487)', () => {
    const withdraw = (status: string, networkFeeDetails: Record<string, unknown>, recipientReceivesUsd?: number) =>
        withOverrides(
            { status, direction: 'withdraw', amount: 64.5, fee: undefined, networkFeeDetails, recipientReceivesUsd },
            { kind: 'CRYPTO_WITHDRAW', transactionCardType: 'withdraw' }
        )

    test('keeps sub-cent fees and delivery amounts in US dollars in Chinese', () => {
        const model = buildReceiptPdfModel(
            withdraw('completed', { state: 'charged', amountDisplay: '< $0.01' }, 64.496),
            t,
            'zh-Hans'
        )
        expect(row(model, 'transaction.rows.networkFee')).toBe('< US$0.01')
        expect(row(model, 'transaction.rows.recipientReceives')).toBe('US$64.50')
    })

    test('a charged fee prints the fee and what the recipient received, after the money rows', () => {
        const model = buildReceiptPdfModel(
            withdraw('completed', { state: 'charged', amountDisplay: '$1.43' }, 63.067329),
            t,
            'en'
        )
        expect(row(model, 'transaction.rows.networkFee')).toBe('$1.43')
        expect(row(model, 'transaction.rows.recipientReceives')).toBe('$63.07')
        const order = labels(model)
        expect(order.indexOf('transaction.rows.recipientReceives')).toBe(
            order.indexOf('transaction.rows.networkFee') + 1
        )
        expect(model.amountDisplay).toBe('-$64.50')
    })

    test.each([{ state: 'pending' }, { state: 'sponsored' }])('a %o fee prints no fee rows', (details) => {
        const model = buildReceiptPdfModel(withdraw('completed', details, 63.07), t, 'en')
        expect(labels(model)).not.toContain('transaction.rows.networkFee')
        expect(labels(model)).not.toContain('transaction.rows.recipientReceives')
    })

    test.each(['failed', 'cancelled', 'refunded'])('a %s withdrawal prints no fee rows', (status) => {
        const model = buildReceiptPdfModel(
            withdraw(status, { state: 'charged', amountDisplay: '$1.43' }, 63.07),
            t,
            'en'
        )
        expect(labels(model)).not.toContain('transaction.rows.networkFee')
        expect(labels(model)).not.toContain('transaction.rows.recipientReceives')
    })
})

describe('buildReceiptPdfModel — app locales', () => {
    // the leading row is the status date: one "Date", from the same rule as
    // the screen's status row
    const localizedCopy: ReadonlyArray<[AppLocale, string, string, string]> = [
        ['en', 'Transaction Receipt', 'Date', 'Transaction ID'],
        ['es-419', 'Comprobante de la transacción', 'Fecha', 'ID de transacción'],
        ['es-AR', 'Comprobante de la transacción', 'Fecha', 'ID de transacción'],
        ['pt-BR', 'Comprovante da transação', 'Data', 'ID da transação'],
        ['zh-Hans', '交易回执', '日期', '交易 ID'],
    ]

    test('covers every supported app locale', () => {
        expect(localizedCopy.map(([locale]) => locale)).toEqual(APP_LOCALES)
    })

    test.each(localizedCopy)('renders receipt copy in %s', async (locale, title, dateLabel, txIdLabel) => {
        const messages = await loadMessages(locale)
        const translate = createTranslator({ locale, messages }) as PdfTranslate
        const model = buildReceiptPdfModel(baseTx, translate, locale)

        expect(model.title).toBe(title)
        expect(model.rows[0].label).toBe(dateLabel)
        expect(model.rows.at(-1)?.label).toBe(txIdLabel)
    })
})

// representative coverage for the authenticated all-kinds pdf that #3159
// introduced (TASK-22452 item 4): a card spend, a p2p transfer and a
// send-link claim each produce a sane model — no access-boundary changes.
describe('buildReceiptPdfModel — representative private kinds', () => {
    test('card spend: fx and status rows, no bank transfer id', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                {
                    direction: 'qr_payment',
                    userName: 'Aerolineas Argentinas',
                    txHash: undefined,
                    currency: { code: 'ARS', amount: '18000' },
                },
                {
                    kind: 'CARD_SPEND_CLEAR',
                    transactionCardType: 'qr_payment',
                    cardPayment: {},
                    receipt: { exchange_rate: '1412' },
                }
            ),
            t,
            'en'
        )
        expect(model.rows[0].label).toBe('transaction.officialReceipt.pdf.date')
        expect(row(model, 'transaction.officialReceipt.pdf.status')).toBe('common.status.completed')
        expect(row(model, 'transaction.rows.to')).toBe('Aerolineas Argentinas')
        expect(row(model, 'common.exchangeRate')).toContain('ARS')
        expect(labels(model)).not.toContain('transaction.rows.transferId')
    })

    test('PIX-key payment: "To" is the owner with the key beside the name', () => {
        const model = buildReceiptPdfModel(
            withOverrides({ userName: 'Maria Da Silva', nameDetail: '123.456.789-09' }),
            t,
            'en'
        )
        expect(row(model, 'transaction.rows.to')).toBe('Maria Da Silva · 123.456.789-09')
    })

    test('p2p direct transfer: counterparty and memo — no bank rows', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                { direction: 'send', userName: 'nacho', memo: 'gracias!', txHash: undefined },
                { kind: 'DIRECT_TRANSFER', transactionCardType: 'send' }
            ),
            t,
            'en'
        )
        expect(model.rows[0].label).toBe('transaction.officialReceipt.pdf.date')
        expect(row(model, 'transaction.rows.to')).toBe('nacho')
        expect(row(model, 'common.comment')).toBe('gracias!')
        expect(labels(model)).not.toContain('transaction.rows.transferId')
    })

    test('send-link claim: recipient side reads From and dates from the claim', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                {
                    direction: 'claim_external',
                    userName: 'kkonrad',
                    txHash: undefined,
                    completedAt: undefined,
                    claimedAt: '2026-08-22T10:00:00.000Z',
                },
                {
                    kind: 'SEND_LINK_CLAIM',
                    transactionCardType: 'receive',
                    originalUserRole: EHistoryUserRole.RECIPIENT,
                }
            ),
            t,
            'en'
        )
        expect(row(model, 'transaction.officialReceipt.pdf.date')).toContain('August 22, 2026')
        expect(row(model, 'transaction.officialReceipt.pdf.from')).toBe('kkonrad')
    })
})

describe('buildReceiptPdfModel — bank deposit sender reference', () => {
    // Free text a third party typed, in a document the owner shares onward.
    test('the payer reference stays out of the document, whatever it says', () => {
        const model = buildReceiptPdfModel(
            withOverrides({ direction: 'bank_deposit' }, { kind: 'ONRAMP', senderReference: 'INVOICE 4471' }),
            t,
            'en'
        )
        expect(labels(model)).not.toContain('transaction.rows.senderNote')
        expect(JSON.stringify(model)).not.toContain('INVOICE 4471')
    })
})

describe('buildReceiptPdfModel — provider', () => {
    test('a bridge offramp names bridge by brand, with its legal page in the small print', () => {
        const model = buildReceiptPdfModel(withOverrides({}, { provider: 'BRIDGE' }), t, 'en')
        expect(row(model, 'provider.label.provider')).toBe('Bridge')
        expect(model.provider).toEqual({
            intro: 'provider.sheetIntro:{"brand":"Bridge"}',
            name: 'Bridge',
            addressLines: [],
            termsUrl: 'https://www.bridge.xyz/legal',
        })
    })

    test("with the owner's residence a bridge receipt prints the serving entity", () => {
        const model = buildReceiptPdfModel(withOverrides({}, { provider: 'BRIDGE', bridgeFlow: 'OFFRAMP' }), t, 'en', {
            residence: 'DE',
            person: { username: 'kkonrad' },
        })
        expect(model.provider?.name).toBe('Bridge Building S.A.')
        expect(model.provider?.addressLines).toEqual(['33, Boulevard Prince Henri', 'L-1724 Luxembourg'])
    })

    test('a card spend names rain as the card provider and keeps the issuer legal name and office', () => {
        const model = buildReceiptPdfModel(withOverrides({}, { provider: 'RAIN' }), t, 'en')
        expect(row(model, 'provider.label.cardProvider')).toBe('Rain')
        expect(model.provider?.name).toBe('Nimbus LLC, doing business as Third National')
        expect(model.provider?.addressLines).toContain('San Juan, PR 00917')
    })

    test('a rhino transfer names rhino but never prints terms the user did not accept', () => {
        const model = buildReceiptPdfModel(withOverrides({}, { provider: 'RHINO' }), t, 'en')
        expect(row(model, 'provider.label.provider')).toBe('Rhino.fi')
        expect(model.provider?.termsUrl).toBeUndefined()
    })

    test('a manteca qr payment names manteca and prints its terms, like every other manteca payment', () => {
        const qr = buildReceiptPdfModel(
            withOverrides({ currency: { amount: '1000', code: 'ARS' } }, { provider: 'MANTECA', kind: 'QR_PAY' }),
            t,
            'en'
        )
        expect(row(qr, 'provider.label.provider')).toBe('Manteca')
        expect(qr.provider?.termsUrl).toBe('https://manteca.dev/es/tyc/arg/crypto')
    })

    test('a peanut-only transfer has no provider row and no small print', () => {
        const model = buildReceiptPdfModel(baseTx, t, 'en')
        expect(labels(model)).not.toContain('provider.label.provider')
        expect(model.provider).toBeUndefined()
    })
})

// TASK-25651: the PDF of an Avenia Pix payout takes its rows from the same config as the screen
describe('buildReceiptPdfModel — Pix payout', () => {
    const E2E = 'E18236120202611061000Fx0Peanut01'
    const pixSend = (pixPayout: Record<string, unknown>, overrides: Record<string, unknown> = {}) =>
        withOverrides(
            {
                direction: 'send',
                userName: 'Bruno Lima',
                nameDetail: '***.444.777-**',
                amount: 18.87,
                currency: { amount: '100.00', code: 'BRL' },
                bankAccountDetails: { identifier: '11144477735', type: 'BANK_PIX' },
                ...overrides,
            },
            {
                provider: 'AVENIA',
                isPix: true,
                transactionCardType: 'send',
                senderName: 'Demo User',
                pixPayout: {
                    pixKey: '11144477735',
                    holderName: 'BRUNO LIMA',
                    bankName: 'Nubank',
                    ownAccount: false,
                    endToEndId: E2E,
                    ...pixPayout,
                },
            }
        )
    const owner = (showFullName: boolean) => ({
        residence: null,
        person: { username: 'demo', fullName: 'Demo User', showFullName },
    })

    test('leads with the reais and keeps the dollars on the Converted line', () => {
        const model = buildReceiptPdfModel(pixSend({}), t, 'en', owner(false))
        expect(model.amountDisplay).toBe('-R$100')
        expect(model.convertedAmountDisplay).toBe('18.87 USD → BRL 100')
    })

    test('prints From, To, the masked CPF key, Bank and the Pix transaction ID', () => {
        const model = buildReceiptPdfModel(pixSend({}), t, 'en', owner(false))
        expect(row(model, 'transaction.officialReceipt.pdf.from')).toBe('demo')
        expect(row(model, 'transaction.rows.to')).toBe('Bruno Lima')
        expect(row(model, 'withdraw.pixKey.placeholder')).toBe('***.444.777-**')
        expect(row(model, 'transaction.rows.bank')).toBe('Nubank')
        expect(row(model, 'transaction.rows.pixTransactionId')).toBe(E2E)
    })

    test('attaches the Avenia payer bank note to the From row on the PDF', () => {
        const model = buildReceiptPdfModel(pixSend({}), t, 'en', owner(false))
        const fromRow = model.rows.find((r) => r.label === 'transaction.officialReceipt.pdf.from')
        expect(fromRow?.note).toBe(
            'transaction.rows.pixPayerNote:{"legalName":"AVENIA SOCIEDADE PRESTADORA DE SERVICOS DE ATIVOS VIRTUAIS LTDA","taxId":"CNPJ 50.224.164/0001-70","bank":"Stark Bank"}'
        )
    })

    test('omits the From row note when the provider has no confirmed payout bank', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                {
                    direction: 'send',
                    userName: 'Bruno Lima',
                    currency: { amount: '100.00', code: 'BRL' },
                },
                {
                    provider: 'MANTECA',
                    isPix: true,
                    senderName: 'Demo User',
                    pixPayout: {
                        pixKey: '11144477735',
                        holderName: 'BRUNO LIMA',
                        bankName: 'Nubank',
                        ownAccount: false,
                        endToEndId: E2E,
                    },
                }
            ),
            t,
            'en'
        )
        const fromRow = model.rows.find((r) => r.label === 'transaction.officialReceipt.pdf.from')
        expect(fromRow?.value).toBe('Demo User')
        expect(fromRow?.note).toBeUndefined()
    })

    test("the owner's PDF names the sender by full name when Show full name is on", () => {
        const model = buildReceiptPdfModel(pixSend({}), t, 'en', owner(true))
        expect(row(model, 'transaction.officialReceipt.pdf.from')).toBe('Demo User')
    })

    test('a shared PDF names the sender as the API sent it', () => {
        const model = buildReceiptPdfModel(pixSend({}), t, 'en')
        expect(row(model, 'transaction.officialReceipt.pdf.from')).toBe('Demo User')
    })

    test("a withdrawal to the user's own key names the Pix key holder in To", () => {
        const own = buildReceiptPdfModel(pixSend({ ownAccount: true, holderName: 'DEMO LEGAL' }), t, 'en', owner(false))
        expect(row(own, 'transaction.officialReceipt.pdf.from')).toBe('demo')
        expect(row(own, 'transaction.rows.to')).toBe('Demo Legal')
        const shared = buildReceiptPdfModel(pixSend({ ownAccount: true, holderName: 'DEMO LEGAL' }, {}), t, 'en')
        expect(row(shared, 'transaction.rows.to')).toBe('Demo Legal')
    })

    test('a pending payout leads with its creation date and has no Pix transaction ID yet', () => {
        const model = buildReceiptPdfModel(
            pixSend({ endToEndId: null }, { status: 'pending', completedAt: undefined }),
            t,
            'en',
            owner(false)
        )
        expect(row(model, 'transaction.officialReceipt.pdf.date')).toContain('2026 - 14:05')
        expect(labels(model)).not.toContain('transaction.rows.pixTransactionId')
        expect(model.convertedAmountDisplay).toBe('≈ 18.87 USD → BRL 100')
    })

    test('a QR payment names the merchant and its bank, and no key', () => {
        const model = buildReceiptPdfModel(
            pixSend(
                { pixKey: null, holderName: 'PADARIA PAO DOURADO LTDA', bankName: 'Banco do Brasil', ownAccount: null },
                { direction: 'qr_payment', bankAccountDetails: undefined }
            ),
            t,
            'en'
        )
        expect(row(model, 'transaction.rows.to')).toBe('Padaria Pao Dourado Ltda')
        expect(row(model, 'transaction.rows.bank')).toBe('Banco do Brasil')
        expect(labels(model)).not.toContain('withdraw.pixKey.placeholder')
    })

    test('a Manteca Pix payout keeps its rows: no payout block, the counterparty row as before', () => {
        const model = buildReceiptPdfModel(
            withOverrides(
                {
                    direction: 'send',
                    userName: 'Maria Da Silva',
                    bankAccountDetails: { identifier: '•••• 8909', type: 'BANK_PIX' },
                },
                { provider: 'MANTECA', isPix: true }
            ),
            t,
            'en'
        )
        expect(row(model, 'transaction.rows.to')).toBe('Maria Da Silva')
        expect(row(model, 'withdraw.pixKey.placeholder')).toBe('•••• 8909')
        expect(labels(model)).not.toContain('transaction.rows.bank')
    })
})
