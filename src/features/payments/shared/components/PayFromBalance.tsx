'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { formatAmountNumber } from '@/utils/currency'

/**
 * The button that pays Peanut from the balance, with the balance under it. The account unlock and a paid bank
 * account both use it, over `useBalanceChargePayment`.
 */
export function PayFromBalance({
    label,
    spendableUsd,
    error,
    loading,
    disabled,
    onPay,
    testId,
}: {
    label: string
    /** the spendable balance in dollars, for the line under the button; left out where a row says it */
    spendableUsd?: number
    error: string | null
    loading: boolean
    disabled: boolean
    onPay: () => void
    testId: string
}) {
    const t = useTranslations('setupRedesign.kycGate.checkout')
    return (
        <div className="flex w-full flex-col gap-2">
            {error && <Callout priority="error">{error}</Callout>}
            <Button
                variant="primary"
                className="w-full"
                loading={loading}
                disabled={disabled}
                onClick={onPay}
                data-testid={testId}
            >
                {label}
            </Button>
            {spendableUsd !== undefined && (
                <p className="text-center text-body-xs text-foreground-secondary">
                    {t('balance', { balance: `$${formatAmountNumber(Math.floor(spendableUsd * 100) / 100)}` })}
                </p>
            )}
        </div>
    )
}
