'use client'

import { useTranslations } from 'next-intl'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import type { CardPosition } from '@/components/Global/Card/card.utils'
import type { BankMethodState } from './useBankMethodState'

/** The "Bank transfer" row, with the badge and disabled state `useBankMethodState` gives it. */
export function BankMethodRow({
    bank,
    onClick,
    testId,
    position,
}: {
    bank: BankMethodState
    onClick: () => void
    testId: string
    /** set by ListGroup: without it the row draws its own full border, a 2px line next to its neighbour */
    position?: CardPosition
}) {
    const tAdd = useTranslations('addMoney')
    const body =
        bank.word === 'under_review'
            ? tAdd('methods.underReviewDetails')
            : bank.word === 'not_approved'
              ? tAdd('methods.notApprovedDetails')
              : tAdd('methods.bankTransferDescription')
    return (
        <ListItem
            title={tAdd('methods.bankTransfer')}
            body={body}
            bodyWrap
            // the bank concept keeps its blue in every state (design.md icon bubble colour: a call site never
            // overrides a concept's colour); the disabled fill, title colour and badge say the state
            leading={<IconBubble {...CONCEPT_ICONS.bank} size="s" />}
            trailing={bank.badge}
            chevron={!bank.blocked}
            disabled={bank.blocked}
            onClick={onClick}
            position={position}
            data-testid={testId}
        />
    )
}
