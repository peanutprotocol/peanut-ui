'use client'

import { PageStack } from '@/components/0_Bruddle/PageStack'
import NavHeader from '@/components/Global/NavHeader'
import { BridgeTosStep } from '@/components/Kyc/BridgeTosStep'
import { USER } from '@/constants/query.consts'
import { DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { corridorOf } from '@/features/verification/accountsDrawerModel'
import { useQueryClient } from '@tanstack/react-query'
import { AddMoneyMethodList } from './AddMoneyMethodList'
import { withReturnTo } from '@/utils/return-to.utils'
import { useTranslations } from 'next-intl'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { trackAddMoney } from './analytics'
import { useEffect, useRef, useState } from 'react'

export function AddMoneyPicker({ onBack, origin }: { onBack: () => void; origin: string | null }) {
    const title = useTranslations('navigation')
    const queryClient = useQueryClient()
    const picker = origin ? withReturnTo('/add-money', origin) : '/add-money'
    const [tosTarget, setTosTarget] = useState<{ country?: string; actionKey?: string } | null>(null)
    const viewed = useRef(false)
    useEffect(() => {
        if (viewed.current) return
        viewed.current = true
        trackAddMoney(ANALYTICS_EVENTS.ADD_MONEY_VIEWED)
    }, [])
    return (
        <>
            <PageStack>
                <NavHeader
                    title={title('add')}
                    onPrev={() => {
                        trackAddMoney(ANALYTICS_EVENTS.ADD_MONEY_BACK_TAPPED, { country_list_source: 'none' })
                        onBack()
                    }}
                />
                {/* the bank hub shares this page's path, so it cannot return to the picker; it returns where the
                    picker would */}
                <AddMoneyMethodList
                    returnTo={picker}
                    bankReturnTo={origin}
                    onAcceptTerms={({ currency, actionKey }) => {
                        const corridor = currency ? corridorOf(currency) : undefined
                        setTosTarget({
                            country: corridor ? DEPOSIT_RAILS[corridor].flagIso2.toUpperCase() : undefined,
                            actionKey,
                        })
                    }}
                />
            </PageStack>
            {tosTarget !== null && (
                <BridgeTosStep
                    visible
                    country={tosTarget.country}
                    actionKey={tosTarget.actionKey}
                    onAccepted={() => {
                        void queryClient.invalidateQueries({ queryKey: [USER] })
                        void queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
                    }}
                    onComplete={() => setTosTarget(null)}
                    onSkip={() => setTosTarget(null)}
                />
            )}
        </>
    )
}
