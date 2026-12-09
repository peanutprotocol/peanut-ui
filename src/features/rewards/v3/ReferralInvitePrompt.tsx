'use client'

import { useState } from 'react'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import { useAuth } from '@/context/authContext'
import ShareButton from '@/components/Global/ShareButton'
import { REFERRAL_V3_INVITE_PROMPT_COOLDOWN_DAYS, REFERRAL_V3_IOS_SHOWS_MONEY } from '@/constants/referral-v3.consts'
import { AskShell } from '@/features/attention/AskShell'
import { useAttentionOptional } from '@/features/attention/AttentionProvider'
import type { AskSurfaceProps } from '@/features/attention/types'
import { useAppOrigin } from '@/hooks/useAppOrigin'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { generateInviteCodeLink } from '@/utils/general.utils'
import { useNativePlatform } from '@/utils/native-platform'
import { referralOfferValues, sharerSeesReferralOffer } from '@/utils/referral-offer.utils'
import { useReferralOfferForMe } from '@/hooks/useReferralOfferForMe'
import { captureShareEvent } from '@/utils/share-events.utils'

const DAY_MS = 24 * 60 * 60 * 1000
const TITLE_KEY = {
    'friend-reward': 'referralInvitePrompt.title',
    'friend-step': 'referralInvitePrompt.titleFriendStep',
    deposit: 'referralInvitePrompt.titleDeposit',
    'third-payment': 'referralInvitePrompt.titleThirdPayment',
} as const

/**
 * the referral v3 invite prompt after a recent trigger (TASK-25382, TASK-25297). the attention manager
 * decides when it opens (the `referral-invite` ask); a share, a close or "not now" snoozes it for the
 * cooldown, which is the weekly cap across triggers. with the ios money switch off, ios reads the twins, which
 * name no reward, money or offer.
 */
const ReferralInvitePrompt = ({ presentation, onAction, onSnoozed }: AskSurfaceProps) => {
    const t = useAppTranslations('global')
    // with the ios money switch off, ios reads the neutral title for every trigger (no money or payment
    // words); so does a missing trigger, so the prompt never claims a reward the user did not earn
    const { isIOSNative } = useNativePlatform()
    const namesTrigger = !isIOSNative || REFERRAL_V3_IOS_SHOWS_MONEY
    // the web copy on ios too once the switch is on: the app translator would swap in the neutral twin
    const tOffer = useReferralOfferTranslations('global')
    // the trigger at open: a history refetch must not change the title on screen
    const attention = useAttentionOptional()
    const [askedFor] = useState(() => attention?.state.referralInviteTrigger)
    const title = namesTrigger && askedFor ? tOffer(TITLE_KEY[askedFor]) : t('iosCopy.referralInvitePrompt.title')
    const snooze = () => onSnoozed(Date.now() + REFERRAL_V3_INVITE_PROMPT_COOLDOWN_DAYS * DAY_MS)
    const offerLive = useReferralOfferForMe()
    const origin = useAppOrigin()
    const { user } = useAuth()
    const username = user?.user.username ?? ''
    const offer = sharerSeesReferralOffer(user?.residence, offerLive) ? referralOfferValues() : null
    const { inviteLink } = generateInviteCodeLink(username, REFERRAL_SOURCES.FIRST_REWARD_PROMPT, origin)

    return (
        <AskShell
            presentation={presentation}
            onClose={snooze}
            concept="friends"
            title={title}
            description={
                offer
                    ? tOffer('inviteFriendsModal.descriptionOffer', offer)
                    : t('inviteFriendsModal.descriptionNoRewards')
            }
            body={
                // askshell leaves 12px under the header; pt-3 makes it the 24px section gap without moving other asks
                <div data-testid="referral-invite-prompt" className="w-full pt-3">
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
                            onAction?.({ cta: 'share' })
                            snooze()
                        }}
                    >
                        {t('inviteFriendsModal.shareCta')}
                    </ShareButton>
                </div>
            }
            tertiaryCta={{ text: t('referralInvitePrompt.notNow'), onClick: snooze }}
        />
    )
}

export default ReferralInvitePrompt
