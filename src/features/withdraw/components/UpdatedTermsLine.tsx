'use client'

import DocsLink from '@/components/Global/DocsLink'
import { legalPolicyForSlug } from '@/constants/legal-policies'
import { useTranslations } from 'next-intl'

/**
 * Shown above the confirm button of a payout that costs the payout fee: the
 * terms say that an existing user accepts it by confirming (TASK-26216). Not for
 * a wire's own fee alone, which is older than these terms.
 */
export function UpdatedTermsLine() {
    const t = useTranslations('withdraw.bank')
    return (
        <p className="text-center text-body-xs text-foreground-secondary">
            {t.rich('acceptUpdatedTerms', {
                terms: (chunks) => (
                    <DocsLink href={legalPolicyForSlug('terms')!.href} className="underline underline-offset-2">
                        {chunks}
                    </DocsLink>
                ),
            })}
        </p>
    )
}
