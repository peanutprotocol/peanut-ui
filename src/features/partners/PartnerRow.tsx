'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import { ProviderSheet } from '@/components/Provider/ProviderSheet'
import { CARD_ISSUER_NAME, PROVIDERS } from '@/constants/providers.consts'
import type { ProviderId } from '@/types/provider.types'
import { BridgeAccountsList } from './BridgeAccountsList'
import { BRIDGE_IDS } from './partnersForUser'
import { PARTNER_ROWS, partnerIcon } from './partnerRows'

interface PartnerRowProps {
    providerId: ProviderId
    position?: CardPosition
}

/**
 * One partner: what it processes, and who it is. A tap opens its legal details, led by the full line
 * (registration or licence, and whom it can report to); Bridge's adds the bank behind each account.
 */
export const PartnerRow = ({ providerId, position }: PartnerRowProps) => {
    const t = useTranslations('partners.row')
    const [open, setOpen] = useState(false)
    const { copy } = PARTNER_ROWS[providerId]
    const { brand } = PROVIDERS[providerId]

    return (
        <>
            <ListItem
                leading={<IconBubble {...partnerIcon(providerId)} size="s" />}
                title={t(`${copy}.title`)}
                body={t(`${copy}.body`, { brand, issuer: CARD_ISSUER_NAME })}
                bodyWrap
                chevron
                position={position}
                onClick={() => setOpen(true)}
                data-testid={`partner-${providerId}`}
            />
            <ProviderSheet
                providerId={providerId}
                open={open}
                onClose={() => setOpen(false)}
                summary={t(`${copy}.detail`, { brand, issuer: CARD_ISSUER_NAME })}
                hideRelationship
            >
                {open && BRIDGE_IDS.includes(providerId) && <BridgeAccountsList />}
            </ProviderSheet>
        </>
    )
}
