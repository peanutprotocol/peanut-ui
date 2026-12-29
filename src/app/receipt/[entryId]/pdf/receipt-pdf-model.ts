import { EHistoryUserRole, getTransactionSign } from '@/utils/history.utils'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { isSendLinkEntry } from '@/components/TransactionDetails/transaction-predicates'
import {
    bankAccountLabelKey,
    receiptAccountIdentifier,
    receiptHeadlineAmount,
    receiptStatusDate,
    type BankAccountLabelKey,
} from '@/components/TransactionDetails/transaction-details.utils'
import {
    isSettledConversion,
    receiptConversionLine,
    receiptConvertedAmount,
    receiptExchangeRate,
    receiptDepositFee,
    receiptProviderFee,
} from '@/components/TransactionDetails/receipt-conversion.utils'
import { pixPayoutPayer, pixPayoutRows } from '@/components/TransactionDetails/pix-payout-rows'
import type { WirePerson } from '@/lib/person/person.types'
import { printableAddress } from '@/utils/general.utils'
import { formatBankAmount } from '@/utils/currency'
import { RECEIPT_COMPANY } from '@/components/TransactionDetails/receipt-company'
import { PROVIDERS } from '@/constants/providers.consts'
import { providerIdForTransaction } from '@/utils/provider.utils'

/** Full-catalog translator (`t('transaction.rows.fee')`), so the PDF reuses
 *  the exact strings the receipt page renders. */
export type PdfTranslate = (key: string, values?: Record<string, string | number>) => string

export interface ReceiptPdfRow {
    label: string
    value: string
    /** short note under the value (e.g. which provider bank sends a Pix payout) */
    note?: string
}

/** The requester, when the route confirmed they own the entry. */
export interface ReceiptPdfOwner {
    /** the owner's verified residence: it picks the Bridge entity */
    residence: string | null
    /** the owner's profile: it names the sender of a Pix payout */
    person: WirePerson
}

export interface ReceiptPdfModel {
    locale: string
    title: string
    issuedBy: string
    companyName: string
    companyAddressLines: readonly string[]
    site: string
    amountDisplay: string
    convertedAmountDisplay?: string
    rows: ReceiptPdfRow[]
    /** small print naming the provider that moved the money */
    provider?: {
        intro: string
        name: string
        addressLines: readonly string[]
        termsUrl?: string
    }
    fileName: string
}

// IBAN / CLABE are scheme names — same in every locale (mirrors the receipt).
const BANK_ACCOUNT_SCHEME_LABELS: Partial<Record<BankAccountLabelKey, string>> = {
    iban: 'IBAN',
    clabe: 'CLABE',
}

const DATE_FALLBACK = '-'

function formatDate(source: string | Date | undefined | null, locale: string): string {
    if (!source) return DATE_FALLBACK
    const date = new Date(source)
    if (isNaN(date.getTime())) return DATE_FALLBACK
    // Same shape as useReceiptDateFormatter ("March 30, 2025 - 14:05").
    const day = new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC',
    }).format(date)
    const time = new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'UTC',
    }).format(date)
    return `${day} - ${time} UTC`
}

/**
 * Everything the PDF renders, derived from the SAME view model the receipt
 * page uses (`mapTransactionDataForDrawer(...).transactionDetails`), so the
 * document can never disagree with the page. Pure — trivially unit-testable
 * and free of react-pdf imports.
 */
/**
 * Ids reach us from the backend and are not UUID-constrained (Manteca
 * synthetics are arbitrary strings), and this value lands in a quoted
 * Content-Disposition filename: a double quote would break out of the quoted
 * string and inject disposition tokens, and a CR/LF would make the Headers
 * constructor throw and turn the receipt into a 500. Keep only characters that
 * are safe unquoted, and bound the length.
 */
function safeFileNamePart(id: string): string {
    const cleaned = id.replace(/[^A-Za-z0-9._-]/g, '')
    return cleaned.slice(0, 64) || 'receipt'
}

export function buildReceiptPdfModel(
    transaction: TransactionDetails,
    t: PdfTranslate,
    locale: string,
    /** only the route's owner check passes one */
    owner?: ReceiptPdfOwner | null
): ReceiptPdfModel {
    const rows: ReceiptPdfRow[] = []
    // A shared Chinese receipt can be read in a market with its own dollar.
    const usd = (display: string) => (locale === 'zh-Hans' ? display.replaceAll('$', 'US$') : display)
    const push = (label: string, value: string | undefined | null, note?: string) => {
        if (value) rows.push(note ? { label, value, note } : { label, value })
    }

    const drawer = transaction.extraDataForDrawer
    const role = drawer?.originalUserRole
    const status = transaction.status
    const isCancelled = status === 'cancelled'
    // Sender-side sendlink rows keep their data after cancel (same exemption
    // as the receipt's `allowCancelledSenderFields`).
    const allowCancelledSenderFields =
        !isCancelled || (isSendLinkEntry(transaction) && role === EHistoryUserRole.SENDER)

    // One date leads the rows: the date of the state the document records,
    // from the same rule as the screen's status row (receiptStatusDate), never
    // the download time. No readable date, no row — never a dash.
    const statusDate = formatDate(receiptStatusDate(transaction)?.date, locale)
    if (statusDate !== DATE_FALLBACK) push(t('transaction.officialReceipt.pdf.date'), statusDate)

    const cardType = drawer?.transactionCardType
    push(t('transaction.officialReceipt.pdf.type'), cardType ? t(`transaction.type.${cardType}`) : undefined)

    // a deposit sent back to the payer is Returned, never Refunded, as on the screen (design.md status words)
    const statusLabel =
        transaction.actionLabelKey === 'type.returnedToSender'
            ? t('transaction.returnedStatus')
            : status
              ? t(`common.status.${status}`)
              : undefined
    push(t('transaction.officialReceipt.pdf.status'), statusLabel)

    // without the owner's residence bridge gets its brand-only record
    const providerId = providerIdForTransaction(transaction, owner?.residence)
    const provider = providerId ? PROVIDERS[providerId] : undefined

    // An Avenia Pix payout names both parties from the receipt's own row config (pixPayoutRows).
    const pixRows = pixPayoutRows(transaction, owner?.person)
    if (pixRows) {
        const pixPayer = pixPayoutPayer(providerId)
        const fromNote = pixPayer
            ? t('transaction.rows.pixPayerNote', {
                  legalName: pixPayer.legalName,
                  taxId: pixPayer.taxId,
                  bank: pixPayer.bank,
              })
            : undefined
        push(t('transaction.officialReceipt.pdf.from'), pixRows.from, fromNote)
        push(t('transaction.rows.to'), pixRows.to)
    } else {
        // Counterparty: FE-generated labels localize via nameKey; raw counterparty
        // data renders via printableAddress (shortens addresses, passes usernames).
        const counterpartyName = transaction.nameKey
            ? t(`transaction.${transaction.nameKey}`, transaction.nameParams)
            : transaction.userName
              ? printableAddress(transaction.userName)
              : undefined
        // A PIX-key payment reads "Maria Da Silva · maria@silva.com.br", as in the drawer title.
        const counterparty = transaction.extraDataForDrawer?.isPeanutCharge
            ? `${transaction.userName} · ${counterpartyName}`
            : counterpartyName && transaction.nameDetail
              ? `${counterpartyName} · ${transaction.nameDetail}`
              : counterpartyName
        push(
            role === EHistoryUserRole.RECIPIENT ? t('transaction.officialReceipt.pdf.from') : t('transaction.rows.to'),
            counterparty
        )
    }

    // Who: always mask bank identifiers. PDF files are explicitly downloadable
    // and shareable, so the unmasked guest-claim exception the in-app receipt
    // makes does not apply.
    if (transaction.bankAccountDetails?.identifier && !isCancelled) {
        const labelKey = bankAccountLabelKey(transaction.bankAccountDetails.type)
        const label =
            labelKey === 'address'
                ? t('transaction.rows.address')
                : labelKey === 'pixKey'
                  ? t('withdraw.pixKey.placeholder')
                  : labelKey === 'account'
                    ? t('setupRedesign.accounts.account')
                    : (BANK_ACCOUNT_SCHEME_LABELS[labelKey] ?? t('transaction.rows.accountNumber'))
        push(
            label,
            receiptAccountIdentifier(transaction.bankAccountDetails.identifier, transaction.bankAccountDetails.type)
        )
    }
    push(t('transaction.rows.bank'), pixRows?.bank)

    // Money, the provider last (receipt-rows ruling)
    push(t('common.exchangeRate'), receiptExchangeRate(transaction))
    push(t('pix.withdraw.fee'), receiptProviderFee(transaction))
    push(t('common.peanutFee'), receiptDepositFee(transaction))

    // The network fee a crypto withdrawal settled, and what arrived. Only a
    // charged fee is printed: the document records what happened, and a
    // pending fee has not happened yet. Same status gate as the screen.
    const deliveredSomething = !['cancelled', 'failed', 'refunded'].includes(status ?? '')
    if (transaction.networkFeeDetails?.state === 'charged' && deliveredSomething) {
        push(t('transaction.rows.networkFee'), usd(transaction.networkFeeDetails.amountDisplay))
        if (transaction.recipientReceivesUsd !== undefined) {
            push(
                t('transaction.rows.recipientReceives'),
                usd(formatBankAmount(transaction.recipientReceivesUsd, 'USD'))
            )
        }
    }

    if (transaction.fee !== undefined && !isCancelled) {
        push(t('transaction.rows.fee'), usd(formatBankAmount(transaction.fee, 'USD')))
    }

    if (provider) {
        push(
            t(providerId === 'third-national' ? 'provider.label.cardProvider' : 'provider.label.provider'),
            provider.brand
        )
    }

    // Trace, then the comment
    if (transaction.txHash) {
        push(t('transaction.rows.txId'), transaction.txHash)
    }

    push(t('transaction.rows.pixTransactionId'), pixRows?.endToEndId)

    if (transaction.memo?.trim() && allowCancelledSenderFields) {
        push(t('common.comment'), transaction.memoKey ? t(`transaction.${transaction.memoKey}`) : transaction.memo)
    }

    // The payer's own reference on a bank deposit is NOT printed. It is free
    // text a third party typed (up to 300 characters), and "Share receipt (PDF)"
    // sends this document onward. The owner still reads it in the receipt drawer.
    // Temporary decision TD-12.

    // One rule for both the screen and this document — see receiptHeadlineAmount.
    const headline = receiptHeadlineAmount(transaction, Number(transaction.amount), getTransactionSign(transaction))
    const amount = formatBankAmount(Math.abs(headline.amount), headline.currency)
    // Same rule as the screen: no conversion on a cancelled entry; settled it
    // is a fact, before that an estimate. Under a dollar headline the line is
    // the other currency; under reais, the screen's Converted line.
    const converted = isCancelled
        ? undefined
        : headline.currency === 'USD'
          ? receiptConvertedAmount(transaction)
          : receiptConversionLine(transaction, headline.sign)

    return {
        locale,
        title: t('transaction.officialReceipt.pdf.title'),
        issuedBy: t('transaction.officialReceipt.pdf.issuedBy'),
        companyName: RECEIPT_COMPANY.name,
        companyAddressLines: RECEIPT_COMPANY.addressLines,
        site: RECEIPT_COMPANY.site,
        amountDisplay: `${headline.sign}${headline.currency === 'USD' ? usd(amount) : amount}`,
        convertedAmountDisplay: converted && !isSettledConversion(transaction) ? `≈ ${converted}` : converted,
        rows,
        provider: provider && {
            intro: t('provider.sheetIntro', { brand: provider.brand }),
            name: provider.legalName ?? provider.brand,
            addressLines: provider.registeredOffice ?? [],
            // only terms the user accepted; peanut alone contracts with rhino
            termsUrl: provider.userContract ? provider.termsUrl : undefined,
        },
        fileName: `peanut-receipt-${safeFileNamePart(transaction.id)}.pdf`,
    }
}
