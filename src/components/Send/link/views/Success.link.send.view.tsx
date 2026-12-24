'use client'

import { Button } from '@/components/0_Bruddle/Button'
import CancelSendLinkDrawer from '@/components/Global/CancelSendLinkDrawer'
import { Icon } from '@/components/Global/Icons/Icon'
import NavHeader from '@/components/Global/NavHeader'
import { SuccessHaptic } from '@/components/Global/SuccessHaptic'
import QRCodeWrapper from '@/components/Global/QRCodeWrapper'
import ShareButton from '@/components/Global/ShareButton'
import { SuccessViewDetailsCard } from '@/components/Global/SuccessViewComponents/SuccessViewDetailsCard'
import { useFriendlyError } from '@/hooks/useFriendlyError'
import { useWallet } from '@/hooks/wallet/useWallet'
import { API_ERROR_CODES, wireErrorCode } from '@/services/api-error'
import { useLinkSendFlow } from '@/context/LinkSendFlowContext'
import { useAuth } from '@/context/authContext'
import { captureException } from '@sentry/nextjs'
import { useQueryClient } from '@tanstack/react-query'
import { useReturnTo } from '@/hooks/useSafeBack'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import useClaimLink from '@/components/Claim/useClaimLink'
import { useToast } from '@/components/0_Bruddle/Toast'
import { TRANSACTIONS } from '@/constants/query.consts'
import { captureShareEvent } from '@/utils/share-events.utils'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useChristmasThemeActive } from '@/features/seasonal/useChristmasThemeActive'
import { useRoomForSanta } from '@/features/seasonal/useRoomForSanta'
import { SeatedSantaEdge } from '@/features/seasonal/SeatedSantaEdge'
import { twMerge } from '@/utils/tw'

const LinkSendSuccessView = () => {
    const t = useTranslations('send')
    const tNav = useTranslations('navigation')
    // rewinds to home past every entry the flow pushed; a replace kept the
    // earlier entries, so back from home re-entered the flow
    const leaveToHome = useReturnTo('/home')
    const { link, attachmentOptions, tokenValue, resetLinkSendFlow } = useLinkSendFlow()
    const queryClient = useQueryClient()
    const { fetchBalance } = useWallet()
    const { user } = useAuth()
    const { cancelLinkAndClaim, pollForClaimConfirmation } = useClaimLink()
    const toast = useToast()
    const friendly = useFriendlyError()
    const [isLoading, setIsLoading] = useState<boolean>(false)
    const [showCancelLinkDrawer, setShowCancelLinkDrawer] = useState(false)
    const roomForSanta = useRoomForSanta()
    const christmasActive = useChristmasThemeActive() && roomForSanta

    const [cancelStatus, setCancelStatus] = useState<'idle' | 'cancelling' | 'cancelled'>('idle')
    const cancelLinkText =
        cancelStatus === 'cancelling'
            ? t('link.cancelling')
            : cancelStatus === 'cancelled'
              ? t('link.cancelled')
              : t('link.cancelLink')

    useEffect(() => {
        return () => {
            // clear state on unmount
            resetLinkSendFlow()
        }
    }, [resetLinkSendFlow])

    return (
        <div
            className={twMerge(
                'flex w-full flex-col justify-start gap-8',
                // with santa on the card, a short screen needs the tighter gaps (here and on the two
                // stacks below) to keep both buttons above the bottom nav
                christmasActive && '[@media_screen_and_(max-height:740px)]:gap-4'
            )}
        >
            <SuccessHaptic />
            <NavHeader
                icon="cancel"
                title={tNav('send')}
                // no reset here: it put the flow back on its create screen, which
                // flashed before home (TASK-23929); the unmount cleanup resets it
                onPrev={leaveToHome}
            />
            <div
                className={twMerge(
                    'my-auto flex flex-grow flex-col justify-center gap-4 md:my-0',
                    christmasActive && '[@media_screen_and_(max-height:740px)]:gap-3'
                )}
            >
                {link && (
                    <SeatedSantaEdge enabled={christmasActive}>
                        <SuccessViewDetailsCard
                            title={t('link.linkCreated')}
                            amountDisplay={tokenValue}
                            description={attachmentOptions.message}
                            status={'completed'}
                            // extra top padding keeps santa's dangling feet clear of the title and status pill;
                            // the short-screen santa is smaller, so its feet need less
                            className={
                                christmasActive ? 'pt-16 [@media_screen_and_(max-height:740px)]:pt-10' : undefined
                            }
                        />
                    </SeatedSantaEdge>
                )}

                {link && <QRCodeWrapper url={link} />}

                {link && (
                    <div
                        className={twMerge(
                            'flex w-full flex-col items-center justify-center gap-4',
                            christmasActive && '[@media_screen_and_(max-height:740px)]:gap-3'
                        )}
                    >
                        <ShareButton
                            url={link}
                            title={t('link.shareLink')}
                            onSuccess={(channel) => {
                                captureShareEvent(ANALYTICS_EVENTS.SEND_LINK_SHARED, {
                                    amount: tokenValue,
                                    channel,
                                })
                            }}
                        >
                            {t('link.shareLink')}
                        </ShareButton>
                        <Button
                            onClick={() => setShowCancelLinkDrawer(true)}
                            variant="secondary"
                            className="flex w-full items-center gap-1"
                            disabled={isLoading || cancelStatus === 'cancelled'}
                            loading={isLoading}
                        >
                            {!isLoading && (
                                <div className="flex items-center">
                                    <Icon name="ban" size={20} />
                                </div>
                            )}
                            <span>{cancelLinkText}</span>
                        </Button>
                    </div>
                )}
            </div>

            {/* Cancel Link Drawer */}
            {link && (
                <CancelSendLinkDrawer
                    showCancelLinkDrawer={showCancelLinkDrawer}
                    setShowCancelLinkDrawer={setShowCancelLinkDrawer}
                    amount={`$ ${tokenValue}`}
                    isLoading={isLoading}
                    onClick={async () => {
                        try {
                            setIsLoading(true)
                            setCancelStatus('cancelling')

                            if (!user?.accounts) {
                                throw new Error('User not found for cancellation')
                            }
                            const walletAddress = user.accounts.find((acc) => acc.type === 'peanut-wallet')?.identifier
                            if (!walletAddress) {
                                throw new Error('No wallet address found for cancellation')
                            }

                            // Cancel the link by claiming it back
                            const txHash = await cancelLinkAndClaim({
                                link,
                                walletAddress,
                                userId: user?.user?.userId,
                            })

                            try {
                                // Wait for transaction confirmation
                                const isConfirmed = txHash || (await pollForClaimConfirmation(link))

                                if (!isConfirmed) {
                                    console.warn('Transaction confirmation timeout - proceeding with refresh')
                                }

                                // Update UI and queries
                                fetchBalance()
                                void queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] }).catch(captureException)

                                setIsLoading(false)
                                setShowCancelLinkDrawer(false)
                                setCancelStatus('cancelled')
                                toast.success(t('link.cancelSuccess'))

                                // Brief delay for toast visibility
                                await new Promise((resolve) => setTimeout(resolve, 1500))
                                leaveToHome()
                            } catch (invalidateError) {
                                console.error('Failed to update after claim:', invalidateError)
                                captureException(invalidateError, {
                                    tags: { feature: 'cancel-link' },
                                    extra: { userId: user?.user?.userId },
                                })

                                // Still navigate even if invalidation fails
                                setIsLoading(false)
                                setShowCancelLinkDrawer(false)
                                setCancelStatus('cancelled')
                                toast.success(t('link.cancelSuccessRefresh'))
                                await new Promise((resolve) => setTimeout(resolve, 1500))
                                leaveToHome()
                            }
                        } catch (error) {
                            if (wireErrorCode(error) === API_ERROR_CODES.LINK_ALREADY_CLAIMED) {
                                // the recipient got there first — the link is CLAIMED, not
                                // failed; home renders it as claimed once refetched
                                setIsLoading(false)
                                setCancelStatus('idle')
                                setShowCancelLinkDrawer(false)
                                toast.info(friendly(error))
                                void queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] }).catch(() => undefined)
                                leaveToHome()
                                return
                            }
                            captureException(error)
                            console.error('Error claiming link:', error)
                            setIsLoading(false)
                            setCancelStatus('idle')
                            toast.error(t('link.cancelFailed'))
                        }
                    }}
                />
            )}
        </div>
    )
}

export default LinkSendSuccessView
