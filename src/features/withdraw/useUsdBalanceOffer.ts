import { formatBankAmount } from '@/utils/currency'
import { DEFAULT_USD_PAYOUT_SPEED, type UsdPayoutSpeed } from './usd-payout-speed'
import { useUsdPayoutSpeeds } from './useUsdPayoutSpeeds'

/**
 * "Withdraw $<balance>" to a dollar account (TASK-26382): the balance is the total, and the button names
 * what the bank gets of it. Null until that is priced, and where the fee leaves the bank less than the minimum.
 */
export function useUsdBalanceOffer({
    balanceUsd,
    speed = DEFAULT_USD_PAYOUT_SPEED,
}: {
    /** The balance to offer, whole cents; undefined prices nothing. */
    balanceUsd: number | undefined
    speed?: UsdPayoutSpeed
}): { bankGets: string } | null {
    const { options } = useUsdPayoutSpeeds({
        enabled: !!balanceUsd,
        customerId: null,
        externalAccountId: null,
        sum: balanceUsd ? { amountUsd: balanceUsd.toFixed(2) } : null,
    })
    const option = options.find((candidate) => candidate.speed === speed)
    return option?.quote && !option.block ? { bankGets: formatBankAmount(option.quote.bankReceivesUsd, 'USD') } : null
}
