import { useBridgeOfframpQuote } from '@/hooks/useBridgeOfframpQuote'
import { formatBankAmount } from '@/utils/currency'
import { meetsBankPayoutMinimum } from './amount-validation'
import { DEFAULT_USD_PAYOUT_SPEED, type UsdPayoutSpeed } from './usd-payout-speed'
import { useUsdPayoutSpeeds } from './useUsdPayoutSpeeds'

/**
 * "Withdraw $<balance>" to a bank account (TASK-26382): the balance is the total, any fee comes out of it, and
 * the button names what the bank gets. Null until that is priced, and where the bank would get less than its
 * minimum.
 */
export function useBalanceOffer({
    currency,
    balanceUsd,
    speed = DEFAULT_USD_PAYOUT_SPEED,
}: {
    /** Lowercase, what the account is paid in; null when it is not a Bridge bank account. */
    currency: string | null
    /** The balance to offer, whole cents; undefined prices nothing. */
    balanceUsd: number | undefined
    /** Dollars only. */
    speed?: UsdPayoutSpeed
}): { bankGets: string } | null {
    const isUsd = currency === 'usd'
    const totalUsd = currency && balanceUsd ? balanceUsd.toFixed(2) : undefined
    const { options } = useUsdPayoutSpeeds({
        enabled: isUsd && !!totalUsd,
        customerId: null,
        externalAccountId: null,
        sum: isUsd && totalUsd ? { amountUsd: totalUsd } : null,
    })
    const { quote } = useBridgeOfframpQuote({ currency: !isUsd && totalUsd ? currency : null, sourceAmount: totalUsd })
    if (!currency || !totalUsd) return null
    if (isUsd) {
        const option = options.find((candidate) => candidate.speed === speed)
        return option?.quote && !option.block
            ? { bankGets: formatBankAmount(option.quote.bankReceivesUsd, 'USD') }
            : null
    }
    const bankGets = quote?.destinationAmount
    return bankGets && meetsBankPayoutMinimum(Number(bankGets), currency)
        ? { bankGets: formatBankAmount(bankGets, currency) }
        : null
}
