'use client'

import { useDepositAccountCopy } from '../useDepositAccountCopy'

/** Its owner asked for a closed account back and got other bank details, so the ones their payers have no longer work. */
export function NewDetailsNotice() {
    const { t } = useDepositAccountCopy()
    return <p className="text-center text-body-xs text-foreground-secondary">{t('opened.newDetails')}</p>
}
