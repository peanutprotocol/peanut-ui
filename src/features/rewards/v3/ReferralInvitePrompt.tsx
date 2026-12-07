'use client'

import { useLocale } from 'next-intl'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import { useAuth } from '@/context/authContext'
import ShareButton from '@/components/Global/ShareButton'
import { AskShell } from '@/features/attention/AskShell'
import type { AskSurfaceProps } from '@/features/attention/types'
import { useAppOrigin } from '@/hooks/useAppOrigin'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { generateInviteCodeLink } from '@/utils/general.utils'
import { referralOfferValues, sharerSeesReferralOffer } from '@/utils/referral-offer.utils'
import { useReferralOfferLive } from '@/features/kill-switches/useKillSwitches'
import { captureShareEvent } from '@/utils/share-events.utils'

/**
 * the one invite prompt after an invited friend's first referral v3 reward (TASK-25382).
 * the attention manager decides when it opens (the `referral-invite` ask); a share or a close
 * answers it for good. ios reads the twins, which name no reward, money or offer.
 */
const ReferralInvitePrompt = ({ presentation, onActed, onDismissed }: AskSurfaceProps) => {
    const t = useAppTranslations('global')
    const tOffer = useReferralOfferTranslations('global')
    const locale = useLocale()
    const offerLive = useReferralOfferLive()
    const origin = useAppOrigin()
    const { user } = useAuth()
    const username = user?.user.username ?? ''
    const offer = sharerSeesReferralOffer(user?.residence, offerLive) ? referralOfferValues(locale) : null
    const { inviteLink } = generateInviteCodeLink(username, REFERRAL_SOURCES.FIRST_REWARD_PROMPT, origin)

    return (
        <AskShell
            presentation={presentation}
            onClose={onDismissed}
            concept="friends"
            title={t('referralInvitePrompt.title')}
            description={
                offer
                    ? tOffer('inviteFriendsModal.descriptionOffer', offer)
                    : t('inviteFriendsModal.descriptionNoRewards')
            }
            body={
                <div data-testid="referral-invite-prompt" className="w-full">
                    <ShareButton
                        url={inviteLink}
                        title={t('inviteFriendsModal.shareSheetTitle')}
                        text={offer ? tOffer('inviteFriendsModal.shareTextOffer', offer) : undefined}
                        className="w-full"
                        onSuccess={(channel) => {
                            captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, {
                                source: REFERRAL_SOURCES.FIRST_REWARD_PROMPT,
                                // without a handle the link carries an empty code that credits nobody
                                link_type: username ? 'invite_code' : 'none',
                                channel,
                            })
                            onActed()
                        }}
                    >
                        {t('inviteFriendsModal.shareCta')}
                    </ShareButton>
                </div>
            }
            tertiaryCta={{ text: t('referralInvitePrompt.notNow'), onClick: onDismissed }}
        />
    )
}

export default ReferralInvitePrompt
