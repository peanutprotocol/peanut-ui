'use client'
import { useState } from 'react'
import { useAppOrigin } from '@/hooks/useAppOrigin'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import { captureShareEvent } from '@/utils/share-events.utils'
import { useLocale } from 'next-intl'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import * as Sentry from '@sentry/nextjs'
import { AskShell } from '@/features/attention/AskShell'
import ShareButton from '../ShareButton'
import DocsLink from '@/components/Global/DocsLink'
import { LINK_BUTTON_CLASSES } from '@/components/0_Bruddle/LinkButton'
import { generateInviteCodeLink } from '@/utils/general.utils'
import { useAuth } from '@/context/authContext'
import { updateUserById } from '@/app/actions/users'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { referralOfferValues, sharerSeesReferralOffer } from '@/utils/referral-offer.utils'
import { useReferralOfferLive } from '@/features/kill-switches/useKillSwitches'
import type { AskSurfaceProps } from '@/features/attention/types'

/**
 * "Peanut is open to everyone": the one-time announcement for accounts that
 * predate open signup. Whether it shows is the attention manager's call (the
 * `early-user` ask reads the server's `showEarlyUserModal`); closing it
 * records `hasSeenEarlyUserModal` on the server.
 */
const EarlyUserDrawer = ({ onDismissed, presentation }: AskSurfaceProps) => {
    const origin = useAppOrigin()
    const t = useAppTranslations('global')
    const tOffer = useReferralOfferTranslations('global')
    const locale = useLocale()
    const offerLive = useReferralOfferLive()
    const { user, fetchUser } = useAuth()
    const offer = sharerSeesReferralOffer(user?.residence, offerLive) ? referralOfferValues(locale) : null
    const inviteLink = generateInviteCodeLink(
        user?.user.username ?? '',
        REFERRAL_SOURCES.EARLY_USER_DRAWER,
        origin
    ).inviteLink
    const userId = user?.user.userId
    const [open, setOpen] = useState(true)

    const handleClose = async () => {
        if (!open) return
        setOpen(false)
        try {
            if (userId) await updateUserById({ userId, hasSeenEarlyUserModal: true })
            fetchUser()
        } catch (e) {
            // the local mark keeps it closed; the server flag is retried on the next close
            Sentry.captureException(e, { tags: { feature: 'attention', ask: 'early-user' } })
        }
        onDismissed()
    }

    return (
        <AskShell
            presentation={presentation}
            visible={open}
            onClose={() => void handleClose()}
            icon="user-plus"
            iconColor="brand"
            tone="peanut"
            title={t('earlyUserModal.title')}
            body={
                <div data-testid="early-user-content" className="flex w-full flex-col items-center gap-4">
                    <p className="text-body-s text-foreground-secondary">{t('earlyUserModal.description')}</p>

                    <ShareButton
                        url={inviteLink}
                        title={t('earlyUserModal.shareSheetTitle')}
                        text={offer ? tOffer('inviteFriendsModal.shareTextOffer', offer) : undefined}
                        onSuccess={(channel) =>
                            captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, {
                                source: REFERRAL_SOURCES.EARLY_USER_DRAWER,
                                // without a handle the link carries an empty code that credits nobody
                                link_type: user?.user.username ? 'invite_code' : 'none',
                                channel,
                            })
                        }
                    >
                        {t('earlyUserModal.shareCta')}
                    </ShareButton>
                    {/* DocsLink keeps the locale + native behavior; the chrome is LinkButton's. mt-2 in the gap-4
                        column keeps the tertiary link 24px under the primary (design.md tertiary CTA) */}
                    <DocsLink href="/en/help" className={`${LINK_BUTTON_CLASSES} mt-2`}>
                        {t('earlyUserModal.seeDetails')}
                    </DocsLink>
                </div>
            }
        />
    )
}

export default EarlyUserDrawer
