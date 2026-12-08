'use client'
import { useAppOrigin } from '@/hooks/useAppOrigin'

import ActionModal from '@/components/Global/ActionModal'
import ShareButton from '@/components/Global/ShareButton'
import { generateInviteCodeLink } from '@/utils/general.utils'
import { ANALYTICS_EVENTS, MODAL_TYPES, REFERRAL_SOURCES, SHARE_CHANNELS } from '@/constants/analytics.consts'
import posthog from 'posthog-js'
import { captureShareEvent } from '@/utils/share-events.utils'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { useAuth } from '@/context/authContext'
import { referralOfferValues, sharerSeesReferralOffer } from '@/utils/referral-offer.utils'
import { useReferralOfferLive } from '@/features/kill-switches/useKillSwitches'
import { useRewardsV3Screen } from '@/features/rewards/v3/useRewardsV3Screen'
import { useEffect, useRef } from 'react'
import QRCode from 'react-qr-code'

interface InviteFriendsModalProps {
    visible: boolean
    onClose: () => void
    username: string
    source?: string
}

/**
 * Shared modal for inviting friends to Peanut. Reframed to "your username
 * IS your invite" — no more raw-code copy line. Friends just need to enter
 * the username on the /setup waitlist gate.
 *
 * Used in: CardSuccessScreen, Profile, PointsPage
 */
export default function InviteFriendsModal({ visible, onClose, username, source }: InviteFriendsModalProps) {
    const origin = useAppOrigin()
    const t = useAppTranslations('global')
    const tOffer = useReferralOfferTranslations('global')
    const offerLive = useReferralOfferLive()
    const { user } = useAuth()
    const { inviteLink } = generateInviteCodeLink(username, REFERRAL_SOURCES.INVITE_MODAL, origin)
    const offer = sharerSeesReferralOffer(user?.residence, offerLive) ? referralOfferValues() : null
    const showRewardsV3 = useRewardsV3Screen()
    // outside the offer the v3 rewards screen promises nothing per friend payment, so neither does its modal
    const noOfferDescription = showRewardsV3
        ? t('inviteFriendsModal.descriptionNoRewards')
        : t('inviteFriendsModal.description')
    const description = offer ? tOffer('inviteFriendsModal.descriptionOffer', offer) : noOfferDescription

    const hasTrackedShow = useRef(false)

    useEffect(() => {
        if (visible && !hasTrackedShow.current) {
            hasTrackedShow.current = true
            posthog.capture(ANALYTICS_EVENTS.MODAL_SHOWN, { modal_type: MODAL_TYPES.INVITE, source })
            posthog.capture(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
                source: source ?? REFERRAL_SOURCES.INVITE_MODAL,
                // this modal always shares generateInviteCodeLink's URL
                link_type: 'invite_code',
                channel: SHARE_CHANNELS.QR_SHOWN,
            })
        }
    }, [visible, source])

    const handleClose = () => {
        posthog.capture(ANALYTICS_EVENTS.MODAL_DISMISSED, { modal_type: MODAL_TYPES.INVITE, source })
        onClose()
    }

    return (
        <ActionModal
            visible={visible}
            onClose={handleClose}
            title={t('inviteFriendsModal.title')}
            description={description}
            tone="peanut"
            icon="user-plus"
            content={
                // one XL/24 section gap (design.md spacing) from the text to the code and from the code to the
                // share button, counted from the QR modules: the 16px white quiet zone reads as gap on the white
                // modal, so the code takes -mt-1 under ActionModal's 12px head margin (12 - 4 + 16) and gap-2 above
                // the button (16 + 8)
                <div className="flex w-full flex-col gap-2">
                    {inviteLink && (
                        // the white p-4 is the QR quiet zone, not decoration: modules
                        // that run to the edge of the code are the scan failure
                        // QRCodeWrapper already guards against the same way
                        <div className="mx-auto -mt-1 size-44 rounded-sm bg-white p-4">
                            <QRCode
                                value={inviteLink}
                                size={120}
                                className="h-auto w-full max-w-full"
                                viewBox="0 0 120 120"
                                level="H"
                            />
                        </div>
                    )}
                    <ShareButton
                        url={inviteLink}
                        title={t('inviteFriendsModal.shareSheetTitle')}
                        text={offer ? tOffer('inviteFriendsModal.shareTextOffer', offer) : undefined}
                        onSuccess={(channel) => {
                            const properties = {
                                source: source ?? REFERRAL_SOURCES.INVITE_MODAL,
                                link_type: 'invite_code',
                                channel,
                            }
                            captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, properties)
                            captureShareEvent(ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED, properties)
                        }}
                    >
                        {t('inviteFriendsModal.shareCta')}
                    </ShareButton>
                </div>
            }
        />
    )
}
