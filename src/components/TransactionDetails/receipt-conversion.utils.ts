import type { TransactionDetails } from './transactionTransformer'
import { isUnquotedPixDeposit } from './transaction-details.utils'
import { isFxBearingFlow } from './transaction-predicates'
import { formatBankAmount, formatFiatRate } from '@/utils/currency'
import { formatCurrency, isStableCoin } from '@/utils/general.utils'

/**
 * A token symbol for a receipt or activity line: upper-cased when the record
 * stores it lower-case (older records say "eth"), otherwise kept as is, because
 * a mixed-case symbol is the token's real spelling (USDe).
 */
export function tokenSymbolForDisplay(symbol: string): string {
    return symbol === symbol.toLowerCase() ? symbol.toUpperCase() : symbol
}

/**
 * The other side of a receipt's conversion: local fiat ("EUR 21.33") first,
 * else a non-stable destination token ("0.000416666 ETH", full decimals so the
 * receipt stays auditable). USD-pegged stablecoins are no conversion. One rule
 * for the details card and the PDF.
 */
export function receiptConvertedAmount(
    transaction: Pick<TransactionDetails, 'currency' | 'tokenSymbol' | 'tokenAmount'> &
        Partial<Pick<TransactionDetails, 'direction' | 'amount' | 'extraDataForDrawer'>>
): string | undefined {
    // An unquoted static Pix deposit leads with its exact BRL amount in the headline and has no
    // USD conversion yet, so showing "Estimate conversion ≈ BRL X" would be redundant and misleading.
    if (isUnquotedPixDeposit(transaction)) return undefined
    const code = transaction.currency?.code
    const amount = transaction.currency?.amount
    if (code && amount) {
        const upper = code.toUpperCase()
        if (upper !== 'USD' && !isStableCoin(upper)) return `${upper} ${formatCurrency(amount)}`
    }
    const tokenSymbol = transaction.tokenSymbol
    if (tokenSymbol && tokenSymbol.toUpperCase() !== 'USD' && !isStableCoin(tokenSymbol) && transaction.tokenAmount) {
        return `${transaction.tokenAmount} ${tokenSymbolForDisplay(tokenSymbol)}`
    }
    return undefined
}

/** "1 USD = EUR 0.88" for a fiat-rail or card entry that carries a rate;
 *  undefined for USD / stablecoin legs and cancelled entries. */
export function receiptExchangeRate(transaction: TransactionDetails): string | undefined {
    const code = transaction.currency?.code?.toUpperCase()
    const rate = transaction.extraDataForDrawer?.receipt?.exchange_rate
    if (!rate || !code || code === 'USD' || isStableCoin(code)) return undefined
    if (!isFxBearingFlow(transaction) || transaction.status === 'cancelled') return undefined
    return `1 USD = ${code} ${formatFiatRate(rate)}`
}

/** "R$0.75": a settled Avenia Pix entry's flat fee, shown only beside its rate (the API sends both or
 *  neither, and a rate with no fee row would not add up to the amounts). */
export function receiptProviderFee(transaction: TransactionDetails): string | undefined {
    const fee = transaction.extraDataForDrawer?.providerFeeBrl
    if (!fee || !receiptExchangeRate(transaction)) return undefined
    return formatBankAmount(fee, 'BRL')
}

/** "€3.00": Peanut's fee on a EUR deposit, as Bridge withheld it. A returned deposit paid none. */
export function receiptDepositFee(transaction: TransactionDetails): string | undefined {
    const fee = transaction.extraDataForDrawer?.depositFeeEur
    if (!fee || transaction.status === 'cancelled' || transaction.status === 'refunded') return undefined
    return formatBankAmount(fee, 'EUR')
}

/**
 * Whether the conversion already happened: the entry settled, or it settled
 * and the money was sent back afterwards. Settled, the receipt states the
 * conversion; before that, it is an estimate. A Pix deposit given back before
 * it was converted stays an estimate.
 */
export function isSettledConversion(transaction: Pick<TransactionDetails, 'status' | 'extraDataForDrawer'>): boolean {
    if (transaction.extraDataForDrawer?.returnedBeforeConversion) return false
    return (
        transaction.status === 'completed' ||
        transaction.status === 'refunded' ||
        !!transaction.extraDataForDrawer?.wasReturned
    )
}

/**
 * A deposit sent back to the payer. The money went back as it came, so its
 * conversion line states the rate it was priced at, not a conversion that
 * happened: the row is the exchange rate, never "Converted" (Aleks, 2026-11-13).
 */
export function isReturnedDeposit(
    transaction: Pick<TransactionDetails, 'direction' | 'status' | 'extraDataForDrawer'>
): boolean {
    return (
        transaction.direction === 'bank_deposit' &&
        (transaction.status === 'refunded' || !!transaction.extraDataForDrawer?.wasReturned)
    )
}

/**
 * The settled conversion as one line, in the direction the money moved:
 * "EUR 21.33 → 24.32 USD" for money coming in, "24.32 USD → ARS 30,000"
 * for money going out. USD, like the rate line ("1 USD = EUR 0.88") and
 * every other rate in the app.
 */
export function receiptConversionLine(
    transaction: Pick<TransactionDetails, 'currency' | 'tokenSymbol' | 'tokenAmount' | 'amount'>,
    sign: '-' | '+' | ''
): string | undefined {
    const converted = receiptConvertedAmount(transaction)
    if (!converted) return undefined
    const usd = Math.abs(Number(transaction.amount))
    const balanceSide = `${formatCurrency(Number.isFinite(usd) ? usd.toString() : '0')} USD`
    return sign === '+' ? `${converted} → ${balanceSide}` : `${balanceSide} → ${converted}`
}
