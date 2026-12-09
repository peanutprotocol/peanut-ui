'use client'

import { useRouter } from 'next/navigation'
import CarouselCTA from '@/components/Home/HomeCarouselCTA/CarouselCTA'
import { useRewardsV3Screen } from '@/features/rewards/v3/useRewardsV3Screen'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { useAttention } from '../../AttentionProvider'
import type { ZoneSurfaceProps } from '../../types'

const b = (chunks: React.ReactNode) => <b>{chunks}</b>

/**
 * Invite someone: the LatAm cashback copy in Argentina and Brazil, the generic copy elsewhere. Both promise
 * rewards as friends pay, which the new rewards no longer give, so a user on the new rewards screen reads
 * the invite modal's own no-promise copy (the gate InviteFriendsModal uses).
 */
export default function InviteCard({ onDismissed }: ZoneSurfaceProps) {
    const t = useAppTranslations('home.carousel')
    const tGlobal = useAppTranslations('global')
    const rewardsV3 = useRewardsV3Screen()
    const router = useRouter()
    const { state } = useAttention()
    const latam = state.geoCountry === 'AR' || state.geoCountry === 'BR'
    const title = latam ? <span>{t.rich('latamInvite.title', { b })}</span> : t('invite.title')
    const description = latam ? <span>{t.rich('latamInvite.description', { b })}</span> : t('invite.description')
    return (
        <CarouselCTA
            title={rewardsV3 ? tGlobal('inviteFriendsModal.title') : title}
            description={rewardsV3 ? tGlobal('inviteFriendsModal.descriptionNoRewards') : description}
            concept="rewards"
            onClose={onDismissed}
            onClick={() => router.push('/rewards')}
        />
    )
}
