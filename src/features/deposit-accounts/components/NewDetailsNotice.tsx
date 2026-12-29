'use client'

import { Callout } from '@/components/0_Bruddle/Callout'
import { useDepositAccountCopy } from '../useDepositAccountCopy'

/** The account was reopened with other bank details, so the ones its payers have no longer work. */
export function NewDetailsNotice() {
    const { t } = useDepositAccountCopy()
    return (
        <Callout priority="attention" title={t('details.newDetailsTitle')}>
            {t('details.newDetailsBody')}
        </Callout>
    )
}
