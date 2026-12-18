'use client'

import { useMemo } from 'react'
import { useLimits } from '@/hooks/useLimits'
import { useCapabilities } from '@/hooks/useCapabilities'
import type { MantecaLimit } from '@/interfaces/interfaces'
import {
    MAX_QR_PAYMENT_AMOUNT_FOREIGN,
    MAX_MANTECA_DEPOSIT_AMOUNT,
    MAX_MANTECA_WITHDRAW_AMOUNT,
} from '@/constants/payment.consts'
import { formatExtendedNumber } from '@/utils/general.utils'
import {
    brlLimitsProvider,
    limitsUnavailable,
    mapToLimitCurrency,
    monthlyRoomValidation,
    type LimitCurrency,
    type LimitFlowType,
    type LimitValidationResult,
} from '../utils'

// threshold for showing warning (percentage of limit remaining after transaction)
const WARNING_THRESHOLD_PERCENT = 30

/** Nothing to check here: no limit applies, or none is known (the API's own limit refusal still holds). */
const NO_LIMIT_CHECK: LimitValidationResult = {
    isBlocking: false,
    isWarning: false,
    remainingLimit: null,
    totalLimit: null,
    message: null,
    daysUntilReset: null,
    limitCurrency: null,
}

export type { LimitCurrency, LimitFlowType, LimitValidationResult }

interface UseLimitsValidationOptions {
    flowType: LimitFlowType
    /** transaction amount in USD */
    amount: number | string | null | undefined
    /**
     * currency code for the transaction (ARS, BRL, USD)
     * for qr payments this determines which manteca limit to check
     * defaults to USD
     */
    currency?: LimitCurrency | string
    /**
     * live exchange rate in local currency per 1 USD (e.g. ARS per USD, BRL per USD).
     * required to compare USD per-transaction caps against local-currency monthly limits
     * and to convert USD amounts when `localAmount` is not provided.
     */
    exchangeRate?: number | null
    /**
     * transaction amount in the local currency (e.g. ARS or BRL), when already known
     * by the caller. avoids rounding drift against local-currency monthly limits.
     */
    localAmount?: number | string | null | undefined
}

/** Parse a user-entered or formatted numeric amount, returning 0 for empty/invalid/non-positive values. */
function parseAmountInput(value: number | string | null | undefined): number {
    if (value == null || value === '') return 0
    const sanitized = typeof value === 'string' ? value.replace(/,/g, '') : value
    const parsed = typeof sanitized === 'string' ? parseFloat(sanitized) : sanitized
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

/** Floor a positive limit to at most 2 decimals so the UI never overstates available room. */
function floorLimitToTwoDecimals(raw: string, numericValue: number): number {
    if (!Number.isFinite(numericValue) || numericValue <= 0) return 0
    const trimmed = raw.trim()
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
        const [intPart, fracPart = ''] = trimmed.split('.')
        const truncated = fracPart ? `${intPart}.${fracPart.slice(0, 2)}` : intPart
        return parseFloat(truncated)
    }
    return numericValue >= 1e13 ? numericValue : Math.floor(numericValue * 100 + 1e-9) / 100
}

function isBrazilExchangeCountry(exchangeCountry: string): boolean {
    const upper = exchangeCountry.toUpperCase()
    return upper === 'BRA' || upper === 'BRAZIL'
}

function findRelevantMantecaLimit(mantecaLimits: MantecaLimit[] | null, currency: LimitCurrency): MantecaLimit | null {
    if (!mantecaLimits || mantecaLimits.length === 0) return null
    const exactMatch = mantecaLimits.find((limit) => limit.asset.toUpperCase() === currency)
    if (exactMatch) return exactMatch
    // Manteca returns Brazil EXCHANGE limits denominated in USDT rather than BRL
    if (currency === 'BRL') {
        return (
            mantecaLimits.find(
                (limit) => limit.asset.toUpperCase() === 'USDT' && isBrazilExchangeCountry(limit.exchangeCountry)
            ) ?? null
        )
    }
    return null
}

/**
 * hook to validate amounts against user's transaction limits.
 * uses the presence of API-returned limits (which are gated behind ENABLED rails on the backend).
 * A BRL operation uses the limits of the provider the API's Pix route for it names: Avenia's monthly
 * room when the route is Avenia's, whatever Manteca limits the user still holds.
 */
export function useLimitsValidation({
    flowType,
    amount,
    currency: currencyInput,
    exchangeRate,
    localAmount,
}: UseLimitsValidationOptions) {
    const { limits, mantecaLimits, bridgeLimits, aveniaLimits, isLoading, hasMantecaLimits, hasBridgeLimits } =
        useLimits()
    const { capabilities } = useCapabilities()

    // normalize currency to valid LimitCurrency type
    const currency = mapToLimitCurrency(currencyInput)
    const servedByAvenia = brlLimitsProvider(capabilities.routes, flowType, currency) === 'avenia'
    // Manteca's limits could not be read for a user who holds Manteca: a local operation checks nothing
    // here (the API still refuses over the limit), and a QR payment never falls to the foreign cap
    const mantecaUnread =
        limitsUnavailable(limits, 'manteca') && !servedByAvenia && (flowType === 'qr-payment' || currency !== 'USD')
    // Avenia's room could not be read for an operation it serves: nothing to check here either
    const aveniaUnread = servedByAvenia && limitsUnavailable(limits, 'avenia')

    // determine if user is "local" (has manteca limits = enabled manteca rails)
    const isLocalUser = hasMantecaLimits

    const validExchangeRate =
        typeof exchangeRate === 'number' && Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : null

    const parsedUsdAmount = useMemo(() => parseAmountInput(amount), [amount])
    const parsedLocalAmount = useMemo(() => parseAmountInput(localAmount), [localAmount])

    // transaction amount in USD: use explicit USD input, or derive from local amount + live rate
    const numericAmount = useMemo(() => {
        if (parsedUsdAmount > 0) return parsedUsdAmount
        if (parsedLocalAmount > 0 && validExchangeRate !== null) {
            return parsedLocalAmount / validExchangeRate
        }
        return 0
    }, [parsedUsdAmount, parsedLocalAmount, validExchangeRate])

    // get relevant manteca limit based on currency (falling back to BRA USDT for Brazil)
    const relevantMantecaLimit = useMemo<MantecaLimit | null>(
        () => findRelevantMantecaLimit(mantecaLimits, currency),
        [mantecaLimits, currency]
    )

    // calculate days until monthly reset (first of next month)
    const daysUntilMonthlyReset = useMemo(() => {
        const now = new Date()
        const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1)
        const diffTime = nextMonth.getTime() - now.getTime()
        return Math.ceil(diffTime / (1000 * 60 * 60 * 24))
    }, [])

    // validate for manteca users (argentina/brazil)
    const mantecaValidation = useMemo<LimitValidationResult>(() => {
        if (!hasMantecaLimits || !relevantMantecaLimit) {
            return NO_LIMIT_CHECK
        }

        // per-transaction max for manteca is always denominated in USD
        const perTxMax = flowType === 'onramp' ? MAX_MANTECA_DEPOSIT_AMOUNT : MAX_MANTECA_WITHDRAW_AMOUNT
        const operationLabel = flowType === 'onramp' ? 'deposit' : flowType === 'offramp' ? 'withdrawal' : 'payment'
        const perTxBlockResult: LimitValidationResult = {
            isBlocking: true,
            isWarning: false,
            remainingLimit: perTxMax,
            totalLimit: perTxMax,
            message: `Maximum ${operationLabel} is $${formatExtendedNumber(perTxMax)} per transaction`,
            daysUntilReset: null, // per-tx limit doesn't reset
            limitCurrency: 'USD',
        }

        const monthlyLimit = parseFloat(relevantMantecaLimit.monthlyLimit)
        const rawAvailableMonthly = parseFloat(relevantMantecaLimit.availableMonthlyLimit)
        if (!Number.isFinite(monthlyLimit) || !Number.isFinite(rawAvailableMonthly)) {
            return numericAmount > perTxMax ? perTxBlockResult : NO_LIMIT_CHECK
        }

        const availableMonthly = floorLimitToTwoDecimals(
            relevantMantecaLimit.availableMonthlyLimit,
            rawAvailableMonthly
        )
        const limitAsset = relevantMantecaLimit.asset.toUpperCase()
        const isMonthlyLimitInUsd = limitAsset === 'USD' || limitAsset === 'USDT'
        const monthlyLimitCurrency: LimitCurrency = isMonthlyLimitInUsd ? 'USD' : mapToLimitCurrency(limitAsset)

        // express the attempted transaction in the exact currency of `relevantMantecaLimit`
        let amountInLimitCurrency: number | null
        if (isMonthlyLimitInUsd) {
            amountInLimitCurrency = numericAmount
        } else if (parsedLocalAmount > 0) {
            amountInLimitCurrency = parsedLocalAmount
        } else if (numericAmount > 0 && validExchangeRate !== null) {
            amountInLimitCurrency = numericAmount * validExchangeRate
        } else if (numericAmount === 0) {
            amountInLimitCurrency = 0
        } else {
            // rate not loaded yet and no local amount given: cannot compare USD against local-currency limit
            amountInLimitCurrency = null
        }

        // express remaining monthly limit in USD solely to determine which cap is tighter when both block
        const availableMonthlyInUsd = isMonthlyLimitInUsd
            ? availableMonthly
            : availableMonthly === 0
              ? 0
              : validExchangeRate !== null
                ? availableMonthly / validExchangeRate
                : null

        const exceedsPerTx = numericAmount > perTxMax
        const hasPositiveAttempt = numericAmount > 0 || parsedLocalAmount > 0
        const exceedsMonthly =
            availableMonthly <= 0
                ? hasPositiveAttempt
                : amountInLimitCurrency !== null && amountInLimitCurrency > availableMonthly

        const monthlyBlockResult: LimitValidationResult = {
            isBlocking: true,
            isWarning: false,
            remainingLimit: availableMonthly,
            totalLimit: monthlyLimit,
            message: `Amount exceeds your remaining limit of ${formatExtendedNumber(availableMonthly)} ${monthlyLimitCurrency}`,
            daysUntilReset: daysUntilMonthlyReset,
            limitCurrency: monthlyLimitCurrency,
        }

        if (exceedsPerTx && exceedsMonthly) {
            // surface the tighter ceiling so the user is not told they can send $2,000 when less remains this month
            return availableMonthlyInUsd !== null && availableMonthlyInUsd < perTxMax
                ? monthlyBlockResult
                : perTxBlockResult
        }

        if (exceedsPerTx) {
            return perTxBlockResult
        }

        if (exceedsMonthly) {
            return monthlyBlockResult
        }

        // if local-currency amount cannot be computed (rate still loading), fail safely without warning
        if (amountInLimitCurrency === null) {
            return {
                isBlocking: false,
                isWarning: false,
                remainingLimit: availableMonthly,
                totalLimit: monthlyLimit,
                message: null,
                daysUntilReset: daysUntilMonthlyReset,
                limitCurrency: monthlyLimitCurrency,
            }
        }

        // check if amount is close to monthly limit (warning) — both values are in monthlyLimitCurrency
        const afterTransaction = availableMonthly - amountInLimitCurrency
        const afterPercent = monthlyLimit > 0 ? (afterTransaction / monthlyLimit) * 100 : 0

        if (afterPercent < WARNING_THRESHOLD_PERCENT && amountInLimitCurrency > 0) {
            return {
                isBlocking: false,
                isWarning: true,
                remainingLimit: availableMonthly,
                totalLimit: monthlyLimit,
                message: `This transaction will use most of your remaining limit`,
                daysUntilReset: daysUntilMonthlyReset,
                limitCurrency: monthlyLimitCurrency,
            }
        }

        return {
            isBlocking: false,
            isWarning: false,
            remainingLimit: availableMonthly,
            totalLimit: monthlyLimit,
            message: null,
            daysUntilReset: daysUntilMonthlyReset,
            limitCurrency: monthlyLimitCurrency,
        }
    }, [
        hasMantecaLimits,
        relevantMantecaLimit,
        numericAmount,
        parsedLocalAmount,
        validExchangeRate,
        daysUntilMonthlyReset,
        flowType,
    ])

    // validate for bridge users (us/europe/mexico) - per transaction limits
    // bridge limits are always in USD
    const bridgeValidation = useMemo<LimitValidationResult>(() => {
        if (!hasBridgeLimits || !bridgeLimits) {
            return NO_LIMIT_CHECK
        }

        // bridge has per-transaction limits, not cumulative
        const perTxLimit =
            flowType === 'onramp'
                ? parseFloat(bridgeLimits.onRampPerTransaction)
                : parseFloat(bridgeLimits.offRampPerTransaction)

        if (numericAmount > perTxLimit) {
            return {
                isBlocking: true,
                isWarning: false,
                remainingLimit: perTxLimit,
                totalLimit: perTxLimit,
                message: `Amount exceeds per-transaction limit of $${formatExtendedNumber(perTxLimit)}`,
                daysUntilReset: null,
                limitCurrency: 'USD',
            }
        }

        // warning when close to per-tx limit
        const usagePercent = perTxLimit > 0 ? (numericAmount / perTxLimit) * 100 : 0
        if (usagePercent > 80 && numericAmount > 0) {
            return {
                isBlocking: false,
                isWarning: true,
                remainingLimit: perTxLimit,
                totalLimit: perTxLimit,
                message: `This amount is close to your per-transaction limit`,
                daysUntilReset: null,
                limitCurrency: 'USD',
            }
        }

        return {
            isBlocking: false,
            isWarning: false,
            remainingLimit: perTxLimit,
            totalLimit: perTxLimit,
            message: null,
            daysUntilReset: null,
            limitCurrency: 'USD',
        }
    }, [hasBridgeLimits, bridgeLimits, flowType, numericAmount])

    // qr payment validation for foreign users (non-manteca kyc)
    // foreign qr limits are always in USD
    const foreignQrValidation = useMemo<LimitValidationResult>(() => {
        if (flowType !== 'qr-payment' || isLocalUser) {
            return NO_LIMIT_CHECK
        }

        // foreign users have a per-transaction limit for qr payments
        if (numericAmount > MAX_QR_PAYMENT_AMOUNT_FOREIGN) {
            return {
                isBlocking: true,
                isWarning: false,
                remainingLimit: MAX_QR_PAYMENT_AMOUNT_FOREIGN,
                totalLimit: MAX_QR_PAYMENT_AMOUNT_FOREIGN,
                message: `QR payment limit is $${MAX_QR_PAYMENT_AMOUNT_FOREIGN.toLocaleString()} per transaction`,
                daysUntilReset: null,
                limitCurrency: 'USD',
            }
        }

        return {
            isBlocking: false,
            isWarning: false,
            remainingLimit: MAX_QR_PAYMENT_AMOUNT_FOREIGN,
            totalLimit: MAX_QR_PAYMENT_AMOUNT_FOREIGN,
            message: null,
            daysUntilReset: null,
            limitCurrency: 'USD',
        }
    }, [flowType, isLocalUser, numericAmount])

    // Avenia's room: Pix in for a deposit, Pix out for a withdrawal, a key send or a QR payment
    const aveniaValidation = useMemo<LimitValidationResult | null>(() => {
        if (!servedByAvenia || !aveniaLimits) return null
        const room = flowType === 'onramp' ? aveniaLimits.deposit : aveniaLimits.payout
        return monthlyRoomValidation(room, numericAmount, daysUntilMonthlyReset)
    }, [servedByAvenia, aveniaLimits, flowType, numericAmount, daysUntilMonthlyReset])

    // combined result - the provider that serves the operation, else manteca for local users, bridge for others
    const validation = useMemo<LimitValidationResult>(() => {
        if (mantecaUnread) {
            return NO_LIMIT_CHECK
        }
        if (servedByAvenia) {
            // no Avenia room read (yet): nothing to check here; the API's limit refusal still holds
            return aveniaValidation ?? NO_LIMIT_CHECK
        }

        // for qr payments
        if (flowType === 'qr-payment') {
            // local users (manteca limits) use manteca limits
            if (isLocalUser && hasMantecaLimits) {
                return mantecaValidation
            }
            // foreign users have fixed per-tx limit
            return foreignQrValidation
        }

        // for onramp/offramp - check which provider applies
        // only use manteca if there's a relevant limit for the currency (prevents skipping bridge validation)
        if (hasMantecaLimits && relevantMantecaLimit) {
            return mantecaValidation
        }
        if (hasBridgeLimits) {
            return bridgeValidation
        }

        // no enabled rails - no limits to validate
        return NO_LIMIT_CHECK
    }, [
        mantecaUnread,
        servedByAvenia,
        aveniaValidation,
        flowType,
        isLocalUser,
        hasMantecaLimits,
        hasBridgeLimits,
        relevantMantecaLimit,
        mantecaValidation,
        bridgeValidation,
        foreignQrValidation,
    ])

    return {
        ...validation,
        isLoading,
        // the effective currency being used for validation
        currency,
        // convenience getters
        hasLimits: hasMantecaLimits || hasBridgeLimits,
        isMantecaUser: hasMantecaLimits,
        isBridgeUser: hasBridgeLimits,
        // the operation's limits are Avenia's: Manteca's limit increase does not apply to it
        servedByAvenia,
        // the serving provider's limits are not available right now (not "no limit")
        limitsUnavailable: mantecaUnread || aveniaUnread,
    }
}
