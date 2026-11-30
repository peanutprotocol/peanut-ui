'use client'

import { ListItem } from '@/components/0_Bruddle/ListItem'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import type { CardPosition } from '@/components/Global/Card/card.utils'
import type { ActivityStatusRow } from '@/features/home/homeVerification'
import { activityRowHref } from '@/features/home/verificationLinks'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'

/**
 * One wait or refusal at the top of Activity after onboarding (TASK-25133, spec 6.2 rule 1): the
 * account or the card, what it is, and its pill. The tap opens Verification with its drawer open.
 */
export function VerificationActivityRow({ row, position }: { row: ActivityStatusRow; position: CardPosition }) {
    const t = useTranslations('home.verification')
    const tRoot = useTranslations()
    const router = useRouter()
    const isCard = row.kind === 'card'
    const name = isCard
        ? tRoot('card.entry.navTitle')
        : row.account.transfer
          ? row.account.currency
          : tRoot('verification.drawers.accountName', { currency: row.account.currency })

    return (
        <ListItem
            position={position}
            data-testid={`verification-activity-${isCard ? 'card' : row.account.currency}`}
            leading={<IconBubble {...(isCard ? CONCEPT_ICONS.card : CONCEPT_ICONS.bank)} size="s" />}
            title={name}
            body={isCard ? t('cardRequest') : t('accountRequest')}
            trailing={<StatusPill word={row.word} />}
            onClick={() => router.push(activityRowHref(row))}
        />
    )
}
