'use client'

import { Callout } from '@/components/0_Bruddle/Callout'
import { useDepositAccountCopy } from '../useDepositAccountCopy'

/** Its owner asked for a closed account back and got other bank details, so the ones their payers have no longer work. */
export function NewDetailsNotice() {
    const { t } = useDepositAccountCopy()
    return (
        <Callout priority="attention" title={t('details.newDetailsTitle')}>
            {t('details.newDetailsBody')}
        </Callout>
    )
}
