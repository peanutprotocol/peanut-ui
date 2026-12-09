'use client'

import { useRouter } from 'next/navigation'
import CarouselCTA from '@/components/Home/HomeCarouselCTA/CarouselCTA'
import { useOldRewardsPromise } from '@/features/rewards/v3/useRewardsV3Screen'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { useAttention } from '../../AttentionProvider'
import type { ZoneSurfaceProps } from '../../types'

const b = (chunks: React.ReactNode) => <b>{chunks}</b>

/**
 * Invite someone: the LatAm cashback copy in Argentina and Brazil, the generic copy elsewhere. Both promise
 * rewards as friends pay, which the new rewards no longer give, so they show only to a user the api has put on
 * the old rewards; everyone else, and everyone until the api answers, reads the invite modal's no-promise copy.
 */
export default function InviteCard({ onDismissed }: ZoneSurfaceProps) {
    const t = useAppTranslations('home.carousel')
    const tGlobal = useAppTranslations('global')
    const oldPromise = useOldRewardsPromise()
    const router = useRouter()
    const { state } = useAttention()
    const latam = state.geoCountry === 'AR' || state.geoCountry === 'BR'
    const title = latam ? <span>{t.rich('latamInvite.title', { b })}</span> : t('invite.title')
    const description = latam ? <span>{t.rich('latamInvite.description', { b })}</span> : t('invite.description')
    return (
        <CarouselCTA
            title={oldPromise ? title : tGlobal('inviteFriendsModal.title')}
            description={oldPromise ? description : tGlobal('inviteFriendsModal.descriptionNoRewards')}
            concept="rewards"
            onClose={onDismissed}
            onClick={() => router.push('/rewards')}
        />
    )
}
