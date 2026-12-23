'use client'

import { useCallback, useMemo } from 'react'
import { useLimits } from '@/hooks/useLimits'
import { useCapabilities } from '@/hooks/useCapabilities'
import {
    MAX_QR_PAYMENT_AMOUNT_FOREIGN,
    MAX_MANTECA_DEPOSIT_AMOUNT,
    MAX_MANTECA_WITHDRAW_AMOUNT,
} from '@/constants/payment.consts'
import { formatExtendedNumber } from '@/utils/general.utils'
import {
    brlLimitsProvider,
    findMantecaLimitForCurrency,
    floorLimitToTwoDecimals,
    limitsUnavailable,
    MANTECA_UNLIMITED_THRESHOLD,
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

/** The amount to check, as the caller holds it. */
export interface LimitCheckAmount {
    /** transaction amount in USD */
    amount: number | string | null | undefined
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
    /**
     * `amount` is the exact USD that moves (typed in USD, or taken from a price lock), so `localAmount`
     * is only its conversion, rounded to a cent. Without this, `amount` may be a rounded-down estimate
     * of `localAmount`, and the higher of the two is checked.
     */
    isUsdExact?: boolean
}

interface UseLimitsValidationOptions extends LimitCheckAmount {
    flowType: LimitFlowType
    /**
     * currency code for the transaction (ARS, BRL, USD)
     * for qr payments this determines which manteca limit to check
     * defaults to USD
     */
    currency?: LimitCurrency | string
}

/** The user's limits for one operation: everything the check needs besides the amount. */
interface OperationLimits extends Pick<
    ReturnType<typeof useLimits>,
    'mantecaLimits' | 'bridgeLimits' | 'aveniaLimits' | 'hasMantecaLimits' | 'hasBridgeLimits'
> {
    flowType: LimitFlowType
    currency: LimitCurrency
    mantecaUnread: boolean
    servedByAvenia: boolean
}

/** Parse a user-entered or formatted numeric amount, returning 0 for empty/invalid/non-positive values. */
function parseAmountInput(value: number | string | null | undefined): number {
    if (value == null || value === '') return 0
    const sanitized = typeof value === 'string' ? value.replace(/,/g, '') : value
    const parsed = typeof sanitized === 'string' ? parseFloat(sanitized) : sanitized
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

/**
 * `localAmount / rate` in USD without floating-point noise: 3,493,240 / 1746.62 computes to
 * 2000.0000000000002, not 2000. One cent of any local currency we serve is worth far more than the
 * ninth decimal, so an amount that is really over a cap stays over it.
 */
function localToUsd(localAmount: number, exchangeRate: number): number {
    return Number((localAmount / exchangeRate).toFixed(9))
}

/** Checks one amount against the user's limits for one operation. */
function validateAmountAgainstLimits(
    {
        flowType,
        currency,
        mantecaLimits,
        bridgeLimits,
        aveniaLimits,
        hasMantecaLimits,
        hasBridgeLimits,
        mantecaUnread,
        servedByAvenia,
    }: OperationLimits,
    { amount, localAmount, exchangeRate, isUsdExact }: LimitCheckAmount
): LimitValidationResult {
    // determine if user is "local" (has manteca limits = enabled manteca rails)
    const isLocalUser = hasMantecaLimits

    const validExchangeRate =
        typeof exchangeRate === 'number' && Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : null

    const parsedUsdAmount = parseAmountInput(amount)
    const parsedLocalAmount = parseAmountInput(localAmount)

    // transaction amount in USD: when both localAmount and live rate are available, take the max with
    // `localAmount / exchangeRate` so 2-decimal USD flooring never lets >$2,000 slip past per-tx caps (F25)
    const numericAmount =
        !isUsdExact && parsedLocalAmount > 0 && validExchangeRate !== null
            ? Math.max(parsedUsdAmount, localToUsd(parsedLocalAmount, validExchangeRate))
            : parsedUsdAmount

    // get relevant manteca limit based on currency (falling back to BRA USDT for Brazil)
    const relevantMantecaLimit = findMantecaLimitForCurrency(mantecaLimits, currency)

    // calculate days until monthly reset (first of next month)
    // counted in calendar days: in a month whose clocks go back, elapsed hours read one day too many at midnight
    const now = new Date()
    const lastDayOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const daysUntilMonthlyReset = lastDayOfMonth - now.getDate() + 1

    // validate for manteca users (argentina/brazil)
    const mantecaValidation = (): LimitValidationResult => {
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
            limitWindow: 'per-transaction',
        }

        const monthlyLimit = parseFloat(relevantMantecaLimit.monthlyLimit)
        const rawAvailableMonthly = parseFloat(relevantMantecaLimit.availableMonthlyLimit)
        const yearlyLimit = parseFloat(relevantMantecaLimit.yearlyLimit)
        const rawAvailableYearly = parseFloat(relevantMantecaLimit.availableYearlyLimit)

        const hasMonthly = Number.isFinite(monthlyLimit) && Number.isFinite(rawAvailableMonthly)
        const hasYearly = Number.isFinite(yearlyLimit) && Number.isFinite(rawAvailableYearly)
        if (!hasMonthly && !hasYearly) {
            return numericAmount > perTxMax ? perTxBlockResult : NO_LIMIT_CHECK
        }

        const monthlyUnlimited = !hasMonthly || rawAvailableMonthly >= MANTECA_UNLIMITED_THRESHOLD
        const yearlyUnlimited = !hasYearly || rawAvailableYearly >= MANTECA_UNLIMITED_THRESHOLD

        const availableMonthly = hasMonthly
            ? floorLimitToTwoDecimals(relevantMantecaLimit.availableMonthlyLimit, rawAvailableMonthly)
            : Infinity
        const availableYearly = hasYearly
            ? floorLimitToTwoDecimals(relevantMantecaLimit.availableYearlyLimit, rawAvailableYearly)
            : Infinity

        // Bind to whichever finite window (monthly or yearly) has less room left; ignore corporate >=1e20 caps
        const yearlyBinding = !yearlyUnlimited && (monthlyUnlimited || availableYearly < availableMonthly)
        const availablePeriod = yearlyBinding ? availableYearly : hasMonthly ? availableMonthly : availableYearly
        const totalPeriod = yearlyBinding ? yearlyLimit : hasMonthly ? monthlyLimit : yearlyLimit
        // Omit the misleading monthly "Resets in N days" countdown when the yearly cap is binding
        const periodDaysUntilReset = yearlyBinding ? null : daysUntilMonthlyReset
        const periodWindow: 'monthly' | 'yearly' = yearlyBinding ? 'yearly' : 'monthly'

        const limitAsset = relevantMantecaLimit.asset.toUpperCase()
        const isPeriodLimitInUsd = limitAsset === 'USD' || limitAsset === 'USDT'
        const periodLimitCurrency: LimitCurrency = isPeriodLimitInUsd ? 'USD' : mapToLimitCurrency(limitAsset)

        // express the attempted transaction in the exact currency of `relevantMantecaLimit`
        let amountInLimitCurrency: number | null
        if (isPeriodLimitInUsd) {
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

        // express remaining period limit in USD solely to determine which cap is tighter when both block
        const availablePeriodInUsd = isPeriodLimitInUsd
            ? availablePeriod
            : availablePeriod === 0
              ? 0
              : validExchangeRate !== null
                ? availablePeriod / validExchangeRate
                : null

        const exceedsPerTx = numericAmount > perTxMax
        const hasPositiveAttempt = numericAmount > 0 || parsedLocalAmount > 0
        const exceedsPeriod =
            availablePeriod <= 0
                ? hasPositiveAttempt
                : amountInLimitCurrency !== null && amountInLimitCurrency > availablePeriod

        const periodBlockResult: LimitValidationResult = {
            isBlocking: true,
            isWarning: false,
            remainingLimit: availablePeriod,
            totalLimit: totalPeriod,
            message: `Amount exceeds your remaining limit of ${formatExtendedNumber(availablePeriod)} ${periodLimitCurrency}`,
            daysUntilReset: periodDaysUntilReset,
            limitCurrency: periodLimitCurrency,
            limitWindow: periodWindow,
        }

        if (exceedsPerTx && exceedsPeriod) {
            // surface the tighter ceiling so the user is not told they can send $2,000 when less remains
            return availablePeriodInUsd !== null && availablePeriodInUsd < perTxMax
                ? periodBlockResult
                : perTxBlockResult
        }

        if (exceedsPerTx) {
            return perTxBlockResult
        }

        if (exceedsPeriod) {
            return periodBlockResult
        }

        // if local-currency amount cannot be computed (rate still loading), fail safely without warning
        if (amountInLimitCurrency === null) {
            return {
                isBlocking: false,
                isWarning: false,
                remainingLimit: availablePeriod,
                totalLimit: totalPeriod,
                message: null,
                daysUntilReset: periodDaysUntilReset,
                limitCurrency: periodLimitCurrency,
                limitWindow: periodWindow,
            }
        }

        // check if amount is close to binding period limit (warning) — both values are in periodLimitCurrency
        const afterTransaction = availablePeriod - amountInLimitCurrency
        const afterPercent = totalPeriod > 0 ? (afterTransaction / totalPeriod) * 100 : 0

        if (afterPercent < WARNING_THRESHOLD_PERCENT && amountInLimitCurrency > 0) {
            return {
                isBlocking: false,
                isWarning: true,
                remainingLimit: availablePeriod,
                totalLimit: totalPeriod,
                message: `This transaction will use most of your remaining limit`,
                daysUntilReset: periodDaysUntilReset,
                limitCurrency: periodLimitCurrency,
                limitWindow: periodWindow,
            }
        }

        return {
            isBlocking: false,
            isWarning: false,
            remainingLimit: availablePeriod,
            totalLimit: totalPeriod,
            message: null,
            daysUntilReset: periodDaysUntilReset,
            limitCurrency: periodLimitCurrency,
            limitWindow: periodWindow,
        }
    }

    // validate for bridge users (us/europe/mexico) - per transaction limits
    // bridge limits are always in USD
    const bridgeValidation = (): LimitValidationResult => {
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
    }

    // qr payment validation for foreign users (non-manteca kyc, or cross-border manteca users without a limit for this currency)
    // foreign qr limits are always in USD
    const foreignQrValidation = (): LimitValidationResult => {
        if (flowType !== 'qr-payment' || (isLocalUser && relevantMantecaLimit !== null)) {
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
    }

    // Avenia's room: Pix in for a deposit, Pix out for a withdrawal, a key send or a QR payment
    const aveniaValidation = (): LimitValidationResult | null => {
        if (!servedByAvenia || !aveniaLimits) return null
        const room = flowType === 'onramp' ? aveniaLimits.deposit : aveniaLimits.payout
        return monthlyRoomValidation(room, numericAmount, daysUntilMonthlyReset)
    }

    // combined result - the provider that serves the operation, else manteca for local users, bridge for others
    if (mantecaUnread) {
        return NO_LIMIT_CHECK
    }
    if (servedByAvenia) {
        // no Avenia room read (yet): nothing to check here; the API's limit refusal still holds
        return aveniaValidation() ?? NO_LIMIT_CHECK
    }

    // for qr payments
    if (flowType === 'qr-payment') {
        // local users with a Manteca limit for this currency use Manteca limits;
        // cross-border Manteca users (e.g. AR account paying BRL QR) fall back to the foreign QR cap (F22)
        if (isLocalUser && hasMantecaLimits && relevantMantecaLimit) {
            return mantecaValidation()
        }
        // foreign users have fixed per-tx limit
        return foreignQrValidation()
    }

    // for onramp/offramp - check which provider applies
    // only use manteca if there's a relevant limit for the currency (prevents skipping bridge validation)
    if (hasMantecaLimits && relevantMantecaLimit) {
        return mantecaValidation()
    }
    if (hasBridgeLimits) {
        return bridgeValidation()
    }

    // no enabled rails - no limits to validate
    return NO_LIMIT_CHECK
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
    isUsdExact,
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

    const validateAmount = useCallback(
        (check: LimitCheckAmount) =>
            validateAmountAgainstLimits(
                {
                    flowType,
                    currency,
                    mantecaLimits,
                    bridgeLimits,
                    aveniaLimits,
                    hasMantecaLimits,
                    hasBridgeLimits,
                    mantecaUnread,
                    servedByAvenia,
                },
                check
            ),
        [
            flowType,
            currency,
            mantecaLimits,
            bridgeLimits,
            aveniaLimits,
            hasMantecaLimits,
            hasBridgeLimits,
            mantecaUnread,
            servedByAvenia,
        ]
    )
    const validation = useMemo(
        () => validateAmount({ amount, localAmount, exchangeRate, isUsdExact }),
        [validateAmount, amount, localAmount, exchangeRate, isUsdExact]
    )

    return {
        ...validation,
        /** the same check for another amount, such as a price lock that is not on screen yet */
        validateAmount,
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
