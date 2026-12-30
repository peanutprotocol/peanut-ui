import { formatFiatRate } from '@/utils/currency'
import { useTranslations } from 'next-intl'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import RateUnavailable from '@/components/Global/RateUnavailable'
import useGetExchangeRate, { type IExchangeRate } from '@/hooks/useGetExchangeRate'
import { getOfframpConfigFromAccount } from '@/utils/bridge.utils'

/**
 * The rate row of a Bridge bank payout. The currency comes from the account
 * TYPE, the way the transfer picks it: a UK IBAN is paid EUR, so it shows a
 * EUR rate, never a GBP one (TASK-23054).
 */
const ExchangeRate = ({ accountType }: Omit<IExchangeRate, 'enabled'>) => {
    const t = useTranslations('exchangeRate.row')
    const tCommon = useTranslations('common')
    const { exchangeRate, isFetchingRate, isRateError, refetchRate } = useGetExchangeRate({ accountType })

    if (isRateError && !isFetchingRate) {
        return <RateUnavailable onRetry={() => void refetchRate()} />
    }

    const currency = getOfframpConfigFromAccount({ type: accountType }).currency.toUpperCase()
    return (
        <DataRow
            loading={isFetchingRate}
            label={tCommon('exchangeRate')}
            moreInfoText={t('appliesWhenConverting', { currency })}
            value={exchangeRate ? `1 USD ≈ ${formatFiatRate(exchangeRate)} ${currency}` : '-'}
        />
    )
}

export default ExchangeRate
