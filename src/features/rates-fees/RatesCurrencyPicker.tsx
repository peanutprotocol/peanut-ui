'use client'

import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { DrawerSelect } from '@/components/0_Bruddle/DrawerSelect'
import { Icon } from '@/components/Global/Icons/Icon'
import { getCurrencyFlagUrl } from '@/constants/countryCurrencyMapping'
import type { SupportedExchangeCurrency } from '@/constants/exchange-currencies.consts'
import { CURRENCY_NAME_KEY, getOrderedCurrencies } from './rates-fees.utils'

interface RatesCurrencyPickerProps {
    currency: SupportedExchangeCurrency
    userCountryCode?: string | null
    onSelectCurrency: (currency: SupportedExchangeCurrency) => void
}

/**
 * The converter's currency chip. Tapping it opens the currency list in a drawer,
 * so the user can change currency without scrolling to "All currencies"
 * (Release 171 QA: the chip looked tappable and did nothing).
 */
export function RatesCurrencyPicker({ currency, userCountryCode, onSelectCurrency }: RatesCurrencyPickerProps) {
    const t = useTranslations('exchangeRate')
    const flagUrl = getCurrencyFlagUrl(currency)

    const options = getOrderedCurrencies(userCountryCode).map((code) => {
        const optionFlag = getCurrencyFlagUrl(code)
        return {
            value: code,
            label: `${code} · ${t(CURRENCY_NAME_KEY[code])}`,
            leading: optionFlag ? (
                <Image
                    src={optionFlag}
                    alt=""
                    width={28}
                    height={28}
                    className="size-7 shrink-0 rounded-full object-cover"
                />
            ) : undefined,
        }
    })

    return (
        <DrawerSelect<SupportedExchangeCurrency>
            title={t('widget.selectCurrency')}
            options={options}
            value={currency}
            onChange={onSelectCurrency}
            trigger={
                <button
                    type="button"
                    aria-label={t('converter.changeCurrencyAria', { currency })}
                    aria-haspopup="dialog"
                    data-testid="rates-currency-picker"
                    className="-mr-1 inline-flex min-h-11 shrink-0 items-center gap-2 rounded-sm px-1 text-label-l text-foreground-primary focus-visible:outline-[3px] focus-visible:outline-action-focus"
                >
                    {flagUrl && (
                        <Image
                            src={flagUrl}
                            alt=""
                            width={20}
                            height={20}
                            className="size-5 rounded-full object-cover"
                        />
                    )}
                    {currency}
                    <Icon name="chevron-down" size={16} className="text-foreground-secondary" />
                </button>
            }
        />
    )
}
