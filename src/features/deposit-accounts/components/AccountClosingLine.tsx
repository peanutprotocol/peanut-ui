'use client'

import { useLocale } from 'next-intl'
import { useEffect, useRef } from 'react'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { formatEffectiveDate } from '@/utils/format.utils'
import { endKey } from '../endKey'
import type { DepositAccountView } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { useKeepDepositAccount } from '../useKeepDepositAccount'

/**
 * The day an account closes because nobody used it, and the one way to keep it.
 * The email and the push tell its owner; this is only where they can act on it, so
 * it is the last line of the screen and gone once it is kept. Their link carries `closing=1`,
 * and then the screen opens at this line.
 */
export function AccountClosingLine({ account }: { account: DepositAccountView }) {
    if (!account.closing?.canKeep) return null
    return <KeepLine accountId={account.id} closing={account.closing} />
}

function KeepLine({
    accountId,
    closing: { closesAt, reason },
}: {
    accountId: string
    closing: NonNullable<DepositAccountView['closing']>
}) {
    const { t } = useDepositAccountCopy()
    const locale = useLocale()
    const keep = useKeepDepositAccount(accountId)
    const line = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (new URLSearchParams(window.location.search).has('closing'))
            line.current?.scrollIntoView?.({ block: 'center' })
    }, [])
    return (
        <div
            ref={line}
            className="flex flex-col items-center gap-2 text-body-xs text-foreground-secondary"
            data-testid="deposit-account-closing"
        >
            <span>{t(endKey(reason), { day: formatEffectiveDate(closesAt, locale) ?? '' })}</span>
            <LinkButton onClick={() => keep.mutate()} disabled={keep.isPending}>
                {t('details.closingKeep')}
            </LinkButton>
        </div>
    )
}
