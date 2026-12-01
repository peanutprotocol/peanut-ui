'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import { ProviderSheet } from '@/components/Provider/ProviderSheet'
import { PROVIDERS } from '@/constants/providers.consts'
import type { ProviderId } from '@/types/provider.types'
import { PARTNER_ROWS, partnerIcon } from './partnerRows'

interface PartnerRowProps {
    providerId: ProviderId
    position?: CardPosition
}

/** One partner: what it does, who it is and where it is licensed. A tap opens its legal details. */
export const PartnerRow = ({ providerId, position }: PartnerRowProps) => {
    const t = useTranslations('partners.row')
    const [open, setOpen] = useState(false)
    const { copy } = PARTNER_ROWS[providerId]

    return (
        <>
            <ListItem
                leading={<IconBubble {...partnerIcon(providerId)} size="s" />}
                title={t(`${copy}.title`)}
                body={t(`${copy}.body`, { brand: PROVIDERS[providerId].brand })}
                bodyWrap
                chevron
                position={position}
                onClick={() => setOpen(true)}
                data-testid={`partner-${providerId}`}
            />
            <ProviderSheet providerId={providerId} open={open} onClose={() => setOpen(false)} />
        </>
    )
}
