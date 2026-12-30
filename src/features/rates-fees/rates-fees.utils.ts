import { formatFeePercent } from '@/utils/fee-percent'
import type { SupportedExchangeCurrency } from '@/constants/exchange-currencies.consts'
import { formatAmountNumber } from '@/utils/currency'
import type { FxFeeSchedule } from '@/utils/fx.utils'

export type RatesDirection = 'add' | 'withdraw'

/** Fallback display order when no user residence matches a supported local rail (EUR first; USD 1:1 kept). */
const DEFAULT_CURRENCY_ORDER: readonly SupportedExchangeCurrency[] = ['EUR', 'ARS', 'BRL', 'USD', 'GBP', 'MXN', 'COP']

const COUNTRY_TO_CURRENCY: Readonly<Record<string, SupportedExchangeCurrency>> = {
    AR: 'ARS',
    BR: 'BRL',
    MX: 'MXN',
    CO: 'COP',
    GB: 'GBP',
    UK: 'GBP',
    US: 'USD',
}

/** Currencies that support QR payments in addition to bank withdrawals. */
export const QR_ENABLED_CURRENCIES: ReadonlySet<SupportedExchangeCurrency> = new Set(['ARS', 'BRL'])

/** Currencies with local-market USD benchmarks (`GET /fx/reference`). */
export const BENCHMARK_CURRENCIES: ReadonlySet<SupportedExchangeCurrency> = new Set(['ARS'])

/** `exchangeRate` catalogue key for each currency's name (the currency list and the converter's picker). */
export const CURRENCY_NAME_KEY = {
    ARS: 'currencies.ARS',
    EUR: 'currencies.EUR',
    USD: 'currencies.USD',
    GBP: 'currencies.GBP',
    MXN: 'currencies.MXN',
    COP: 'currencies.COP',
    BRL: 'currencies.BRL',
} as const satisfies Record<SupportedExchangeCurrency, string>

export const DEFAULT_INPUT_AMOUNT: Readonly<Record<SupportedExchangeCurrency, string>> = {
    ARS: '100000',
    EUR: '500',
    USD: '500',
    GBP: '500',
    MXN: '5000',
    COP: '500000',
    BRL: '500',
}

export function defaultCurrencyForCountry(countryCode: string | null | undefined): SupportedExchangeCurrency {
    const normalized = countryCode?.trim().toUpperCase()
    if (normalized && Object.hasOwn(COUNTRY_TO_CURRENCY, normalized)) {
        return COUNTRY_TO_CURRENCY[normalized]
    }
    return 'EUR'
}

/**
 * Adaptable currency order: puts the user's primary local currency first
 * (`AR → ARS`, `BR → BRL`, otherwise `EUR` first), keeping `USD` (1:1) visible.
 */
export function getOrderedCurrencies(countryCode: string | null | undefined): SupportedExchangeCurrency[] {
    const primary = defaultCurrencyForCountry(countryCode)
    return [primary, ...DEFAULT_CURRENCY_ORDER.filter((code) => code !== primary)]
}

/**
 * Pure bilateral conversion:
 * - `add`: local currency → USD balance (subtracts any flat local-currency fee before converting).
 * - `withdraw`: USD balance → local currency (subtracts any mandatory flat local-currency fee from proceeds).
 */
export function convertCurrencyAmount(params: {
    amount: number
    rate: number
    direction: RatesDirection
    flatFeeLocal?: number
}): number {
    const { amount, rate, direction, flatFeeLocal = 0 } = params
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(rate) || rate <= 0) return 0
    if (direction === 'add') {
        return Math.max(0, (amount - flatFeeLocal) / rate)
    }
    return Math.max(0, amount * rate - flatFeeLocal)
}

/**
 * Parse a user-typed decimal string respecting locale grouping while tolerating
 * dot-decimal entry (e.g. `0.5`, `12.34`) on Spanish and Portuguese keyboards.
 */
export function parseLocaleAmount(raw: string, locale: string): number {
    const cleaned = raw.replace(/[^\d.,]/g, '')
    if (!cleaned) return 0
    const usesCommaDecimal = locale.startsWith('es') || locale.startsWith('pt')
    const hasDot = cleaned.includes('.')
    const hasComma = cleaned.includes(',')

    let normalized: string
    if (hasDot && hasComma) {
        // Whichever separator appears last is the decimal separator.
        normalized =
            cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
                ? cleaned.replace(/\./g, '').replace(',', '.')
                : cleaned.replace(/,/g, '')
    } else if (hasComma) {
        const commaCount = (cleaned.match(/,/g) ?? []).length
        if (usesCommaDecimal) {
            normalized = commaCount > 1 ? cleaned.replace(/,/g, '') : cleaned.replace(',', '.')
        } else {
            // In English, treat `1,500` or multiple commas as thousands; `0,5` or `12,34` as decimal.
            const isThousands = commaCount > 1 || /^[1-9]\d{0,2},\d{3}$/.test(cleaned)
            normalized = isThousands ? cleaned.replace(/,/g, '') : cleaned.replace(',', '.')
        }
    } else if (hasDot) {
        const dotCount = (cleaned.match(/\./g) ?? []).length
        if (usesCommaDecimal) {
            // In es/pt, treat `100.000` or `1.500` as thousands grouping; treat `0.5`, `0.500`, `12.34` as decimal.
            const isThousands = dotCount > 1 || /^[1-9]\d{0,2}\.\d{3}$/.test(cleaned)
            normalized = isThousands ? cleaned.replace(/\./g, '') : cleaned
        } else {
            normalized = dotCount > 1 ? cleaned.replace(/\./g, '') : cleaned
        }
    } else {
        normalized = cleaned
    }

    const parsed = Number.parseFloat(normalized)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

/**
 * Static fallback mirroring `peanut-api-ts/src/fx/fees.ts` so the Fees tab stays
 * accurate if `/fx/fees` has not rolled out to an environment yet or times out.
 */
export const FALLBACK_FEE_SCHEDULE: FxFeeSchedule = {
    bankTransfers: [
        {
            id: 'usd-deposit',
            currency: 'USD',
            rails: ['ach_push', 'fednow', 'wire'],
            direction: 'deposit',
            flatFee: '0',
            payer: 'peanut',
        },
        {
            id: 'usd-ach-out',
            currency: 'USD',
            rails: ['ach', 'ach_same_day'],
            direction: 'withdraw',
            flatFee: '0',
            payer: 'peanut',
        },
        {
            id: 'usd-wire-out',
            currency: 'USD',
            rails: ['wire'],
            direction: 'withdraw',
            flatFee: '20.00',
            payer: 'provider',
            minAmount: '21.00',
        },
        {
            id: 'eur-sepa',
            currency: 'EUR',
            rails: ['sepa'],
            direction: 'both',
            flatFee: '0',
            payer: 'peanut',
        },
        {
            id: 'gbp-fps',
            currency: 'GBP',
            rails: ['faster_payments'],
            direction: 'both',
            flatFee: '0',
            payer: 'peanut',
        },
        {
            id: 'mxn-spei',
            currency: 'MXN',
            rails: ['spei'],
            direction: 'both',
            flatFee: '0',
            payer: 'peanut',
        },
        {
            id: 'cop-local',
            currency: 'COP',
            rails: ['bre_b'],
            direction: 'both',
            flatFee: '0',
            payer: 'peanut',
        },
        {
            id: 'ars-local',
            currency: 'ARS',
            rails: ['cbu_cvu', 'qr'],
            direction: 'both',
            flatFee: '0',
            payer: 'peanut',
        },
        {
            id: 'brl-pix-br',
            currency: 'BRL',
            rails: ['pix'],
            direction: 'both',
            flatFee: '0.75',
            payer: 'provider',
            residency: 'BR',
            minDeposit: '20',
            minPayout: '5',
        },
    ],
    card: {
        issuanceUsd: '0',
        monthlyUsd: '0',
        topUpUsd: '0',
        peanutPaymentFeePct: '0',
        thirdPartyNote: 'visa_network',
    },
    crypto: {
        depositsUsd: '0',
        peanutFeeUsd: '0',
        otherNetworksDeliveryFee: 'live_quote',
        networkFeeWithdrawals: [
            { chain: 'SOLANA', flatFeeUsd: '0.50', pctFee: '0.0007', minWithdrawalUsd: '1.00' },
            { chain: 'TRON', flatFeeUsd: '1.40', pctFee: '0.0007', minWithdrawalUsd: '10.10' },
            { chain: 'ETHEREUM', flatFeeUsd: '1.50', pctFee: '0.0007', minWithdrawalUsd: '5.05' },
        ],
    },
    generatedAt: '2026-11-27T00:00:00.000Z',
}

/**
 * Peanut's percentage fee as a fraction (0.003), or null when the schedule
 * states none: adding EUR while the deposit fee is on, and withdrawing USD
 * while the payout fee is on (TASK-26216). Every USD rail has the same one.
 */
export function getPctFee(
    schedule: FxFeeSchedule,
    currency: SupportedExchangeCurrency,
    direction: RatesDirection
): number | null {
    const key = direction === 'add' ? 'depositPctFee' : 'withdrawPctFee'
    const row = schedule.bankTransfers.find((entry) => entry.currency === currency && entry[key])
    const fee = Number(row?.[key])
    return Number.isFinite(fee) && fee > 0 ? fee : null
}

/** What a USD withdrawal pays no percentage on each month, or 0 when all of it pays. */
export function getMonthlyFreeUsd(
    schedule: FxFeeSchedule,
    currency: SupportedExchangeCurrency,
    direction: RatesDirection
): number {
    if (currency !== 'USD' || direction !== 'withdraw') return 0
    const row = schedule.bankTransfers.find((entry) => entry.currency === 'USD' && entry.withdrawFreeMonthlyUsd)
    return Number(row?.withdrawFreeMonthlyUsd ?? 0) || 0
}

/** What a withdrawal that brings the bank less than `belowUsd` pays on top, by the public table; null for none. */
export function getSmallPayout(
    schedule: FxFeeSchedule,
    currency: SupportedExchangeCurrency,
    direction: RatesDirection
): { feeUsd: number; belowUsd: number } | null {
    if (direction !== 'withdraw') return null
    const small = schedule.bankTransfers.find(
        (row) => row.currency === currency && row.withdrawSmallPayout
    )?.withdrawSmallPayout
    return small ? { feeUsd: Number(small.feeUsd), belowUsd: Number(small.belowUsd) } : null
}

/**
 * The fees inside a withdrawal of `totalUsd`, in dollars, as the API counts them: on what the bank gets, to the
 * cent, for the largest sum whose own total fits. `flatFeeUsd` is known before and only takes its room. A total
 * under its fee brings the bank nothing and still names that fee. Null for a total too large to count in cents.
 */
export function payoutFeesInTotal(
    totalUsd: number,
    {
        pctFee = 0,
        monthlyFreeUsd = 0,
        flatFeeUsd = 0,
        small = null,
    }: {
        pctFee?: number
        monthlyFreeUsd?: number
        flatFeeUsd?: number
        small?: { feeUsd: number; belowUsd: number } | null
    }
): { pctUsd: number; smallUsd: number } | null {
    const toCents = (usd: number) => Math.round(usd * 100)
    const bps = Math.round(pctFee * 10_000)
    const freeCents = toCents(monthlyFreeUsd)
    const belowCents = small ? toCents(small.belowUsd) : 0
    const pct = (bank: number) => Math.round((Math.max(0, bank - freeCents) * bps) / 10_000)
    const smallFee = (bank: number) =>
        !small || bank >= belowCents || (freeCents > 0 && bank <= freeCents)
            ? 0
            : Math.min(toCents(small.feeUsd), belowCents + pct(belowCents) - bank - pct(bank))
    const available = Math.max(0, toCents(totalUsd - flatFeeUsd))
    // above it the search never ends: the midpoint of two sums rounds back to one of them
    if (available * 10_000 > Number.MAX_SAFE_INTEGER) return null
    let bank = 0
    let tooMuch = available + 1
    while (tooMuch - bank > 1) {
        const middle = Math.floor((bank + tooMuch) / 2)
        if (middle + pct(middle) + smallFee(middle) <= available) bank = middle
        else tooMuch = middle
    }
    const smallCents = available > 0 ? smallFee(Math.max(bank, 1)) : 0
    return { pctUsd: bank > 0 && bps > 0 ? (available - bank - smallCents) / 100 : 0, smallUsd: smallCents / 100 }
}

/** The API states same-day ACH on a row of its own only while it has a fee (TASK-26216). */
const USD_SAME_DAY_ROW_ID = 'usd-ach-same-day-out'

/** Find a non-zero flat fee for the converter card (returns null when $0 so no zero-fee row renders). */
export function getActiveFlatFeeForCurrency(
    schedule: FxFeeSchedule,
    currency: SupportedExchangeCurrency,
    direction: RatesDirection,
    userCountryCode?: string | null
): { amount: number; currency: string; payer: 'peanut' | 'provider'; railHint?: string } | null {
    const isBrResident = userCountryCode?.trim().toUpperCase() === 'BR'
    // the schedule names adding money 'deposit'
    const rowDirection = direction === 'add' ? 'deposit' : 'withdraw'
    for (const row of schedule.bankTransfers) {
        // same-day ACH is optional and never comes off the estimate: the USD line names its fee
        if (row.currency !== currency || row.id === USD_SAME_DAY_ROW_ID) continue
        if (row.direction !== 'both' && row.direction !== rowDirection) continue
        if (row.residency === 'BR' && !isBrResident) continue
        const amount = Number(row.flatFee)
        if (Number.isFinite(amount) && amount > 0) {
            return {
                amount,
                currency: row.currency,
                payer: row.payer,
                railHint: row.id === 'usd-wire-out' ? 'wire' : undefined,
            }
        }
    }
    return null
}

/** A flat fee as the fee list shows it: "$0", "$20", "€0.50". */
export function formatMoneyFee(amountStr: string, symbol: string, locale: string): string {
    const n = Number(amountStr)
    if (!Number.isFinite(n) || n === 0) return `${symbol}0`
    const hasCents = Math.abs(n % 1) > 1e-6
    return `${symbol}${formatAmountNumber(n, hasCents ? 2 : 0, hasCents ? 2 : 0, locale)}`
}

/**
 * The USD withdrawal fees from the schedule the Fees tab shows: standard ACH in full ("$0", "0.5%"),
 * and what same-day ACH and a wire add to it ("+$5", "+$20"). An extra is null when it costs nothing more.
 */
export function usdPayoutFees(
    schedule: FxFeeSchedule,
    locale: string
): { ach: string; sameDayExtra: string | null; wireExtra: string | null } {
    const row = (id: string) => schedule.bankTransfers.find((entry) => entry.id === id)
    const ach = row('usd-ach-out')
    const achFlat = Number(ach?.flatFee ?? '0')
    // every USD rail has the same percentage, so only the flat parts can differ
    const extra = (id: string) => {
        const more = Number(row(id)?.flatFee ?? '0') - achFlat
        return more > 0 ? `+${formatMoneyFee(String(more), '$', locale)}` : null
    }
    const flat = formatMoneyFee(String(achFlat), '$', locale)
    const percent = ach?.withdrawPctFee ? formatFeePercent(Number(ach.withdrawPctFee) * 100) : null
    return {
        ach: percent ? (achFlat > 0 ? `${flat} + ${percent}` : percent) : flat,
        sameDayExtra: extra(USD_SAME_DAY_ROW_ID),
        wireExtra: extra('usd-wire-out'),
    }
}
