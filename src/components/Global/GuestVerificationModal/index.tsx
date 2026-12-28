'use client'

import { inviteFlowUrl, saveRedirectUrl, toInviteCode } from '@/utils/general.utils'
import ActionModal from '../ActionModal'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { generateInviteCodeLink } from '@/utils/general.utils'
import { BANK_ACCOUNT_HREF } from '@/utils/unlock-payments.utils'
import { isCapacitor } from '@/utils/capacitor'
import { stashInvite } from '@/utils/invite-stash'
import { EInviteType } from '@/services/services.types'

interface GuestVerificationModalProps {
    description: string
    isOpen: boolean
    onClose: () => void
    secondaryCtaLabel: string
    redirectToVerification?: boolean
    inviterUsername?: string
}

export const GuestVerificationModal = ({
    isOpen,
    onClose,
    description,
    secondaryCtaLabel,
    redirectToVerification,
    inviterUsername,
}: GuestVerificationModalProps) => {
    const t = useTranslations('global')
    const router = useRouter()
    return (
        <ActionModal
            visible={isOpen}
            onClose={onClose}
            title={t('guestVerificationModal.title')}
            description={description}
            tone="attention"
            ctaClassName="md:flex-col gap-4"
            ctas={[
                {
                    text: t('guestVerificationModal.getStartedCta'),
                    shadowSize: '4',
                    className: 'md:py-2',
                    onClick: () => {
                        saveRedirectUrl()
                        if (inviterUsername && isCapacitor()) {
                            // The web invite link is another origin for the app: the phone opens it in a
                            // browser, whose main button is the store. Sign up here and come back to the claim.
                            const inviteCode = toInviteCode(inviterUsername)
                            stashInvite(inviteCode, EInviteType.PAYMENT_LINK)
                            const { pathname, search, hash } = window.location
                            router.push(inviteFlowUrl(inviteCode, encodeURIComponent(pathname + search + hash)))
                        } else if (inviterUsername) {
                            const { inviteLink } = generateInviteCodeLink(inviterUsername)
                            router.push(inviteLink)
                        } else if (redirectToVerification) {
                            router.push(`/setup?redirect_uri=${encodeURIComponent(BANK_ACCOUNT_HREF)}`)
                            return
                        } else {
                            router.push('/setup')
                        }
                    },
                },
                {
                    text: secondaryCtaLabel,
                    variant: 'secondary',
                    className: 'w-full',
                    onClick: () => {
                        onClose()
                    },
                },
            ]}
            preventClose={false}
        />
    )
}
