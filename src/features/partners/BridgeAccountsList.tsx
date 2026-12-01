'use client'

import { useTranslations } from 'next-intl'
import Card from '@/components/Global/Card'
import { PaymentInfoRow } from '@/components/Payment/PaymentInfoRow'
import { useDepositAccounts } from '@/features/deposit-accounts/useDepositAccounts'

/**
 * In the Bridge sheet: the bank behind each Bridge account the user holds, as Bridge's own deposit
 * instructions name it. Bridge picks the bank per currency (Lead Bank for USD, Banking Circle for EUR
 * in its docs), so the list reads the live answer rather than a table that could drift.
 */
export const BridgeAccountsList = () => {
    const t = useTranslations('partners.accounts')
    const { accounts } = useDepositAccounts()
    const held = Object.values(accounts).filter(
        (account) => !!account && account.railId.startsWith('bridge.') && !!account.instructions?.bankName
    ) as NonNullable<(typeof accounts)[keyof typeof accounts]>[]
    if (!held.length) return null

    return (
        <div className="flex flex-col gap-2">
            <h3 className="text-body-m-semibold text-foreground-primary">{t('heading')}</h3>
            <Card position="solo" className="px-4 py-0">
                {held.map((account, index) => (
                    <PaymentInfoRow
                        key={account.id}
                        label={t('label', { currency: account.currency })}
                        value={[account.instructions?.bankName, account.instructions?.bankAddress]
                            .filter(Boolean)
                            .join(', ')}
                        hideBottomBorder={index === held.length - 1}
                    />
                ))}
            </Card>
            <p className="text-body-s text-foreground-secondary">{t('reporting')}</p>
        </div>
    )
}
