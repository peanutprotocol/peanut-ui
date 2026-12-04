import { formatBankAmount } from '@/utils/currency'

/**
 * A fee percentage as the app writes it: "0.3%", "0.07%". The number is a
 * percent ("0.3" = 0.3%); callers holding a fraction (0.003) multiply by 100
 * first. Same shape as the crypto network fees on Rates & fees.
 */
export function formatFeePercent(percent: string | number): string {
    const value = Number(percent)
    if (!Number.isFinite(value)) return '0%'
    return `${value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`
}

/**
 * Peanut's fee on a deposit as one value: "0.3% (€3)". `feeFraction` is the
 * quote's fraction (0.003). Without an amount yet, the percentage alone.
 */
export function formatDepositFee(amount: number | null, currency: string, feeFraction: number): string {
    const percent = formatFeePercent(feeFraction * 100)
    if (amount === null || !(amount > 0)) return percent
    return `${percent} (${formatBankAmount(amount * feeFraction, currency)})`
}
