'use client'

import { useRouter } from 'next/navigation'
import CarouselCTA from '@/components/Home/HomeCarouselCTA/CarouselCTA'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import type { ZoneSurfaceProps } from '../../types'

/**
 * invite someone: uses the invite modal's neutral no-promise copy everywhere.
 */
export default function InviteCard({ onDismissed }: ZoneSurfaceProps) {
    const tGlobal = useAppTranslations('global')
    const router = useRouter()
    return (
        <CarouselCTA
            title={tGlobal('inviteFriendsModal.title')}
            description={tGlobal('inviteFriendsModal.descriptionNoRewards')}
            concept="rewards"
            onClose={onDismissed}
            onClick={() => router.push('/rewards')}
        />
    )
}
