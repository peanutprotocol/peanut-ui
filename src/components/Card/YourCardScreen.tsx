'use client'

import { formatFiniteDisplay } from '@/utils/currency'
import { type FC, type ReactNode, useCallback, useRef, useState } from 'react'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Section } from '@/components/0_Bruddle/Section'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import posthog from 'posthog-js'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import NavHeader from '@/components/Global/NavHeader'
import { Icon } from '@/components/Global/Icons/Icon'
import { Callout } from '@/components/0_Bruddle/Callout'
import { Button } from '@/components/0_Bruddle/Button'
import { useToast } from '@/components/0_Bruddle/Toast'
import CardFace, { type CopyableCardField } from '@/components/Card/CardFace'
import AppleWalletRow from '@/components/Card/AppleWalletRow'
import GoogleWalletButton from '@/components/Card/GoogleWalletButton'
import WalletRefusal from '@/components/Card/WalletRefusal'
import CancelCardModal from '@/components/Card/CancelCardModal'
import { ProviderFinePrint } from '@/components/Provider/ProviderFinePrint'
import LockCardModal from '@/components/Card/LockCardModal'
import CardQuickControls from '@/components/Card/CardQuickControls'
import { CARD_LIMITS_QUERY_KEY } from '@/components/Card/CardLimitEditDrawer'
import { shouldShowAutoRenewBanner, daysUntilExpiry } from '@/components/Card/cardExpiry.utils'
import { useModalsContext } from '@/context/ModalsContext'
import { useCardReveal } from '@/hooks/useCardReveal'
import { usePushProvisioning } from '@/hooks/usePushProvisioning'
import { useWalletPlatform } from '@/hooks/useWalletPlatform'
import { useCardCollateralReturn } from '@/hooks/wallet/useCardCollateralReturn'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import { useCardFundingAccess } from '@/hooks/useCardFundingAccess'
import { RAIN_CARD_FUNDING_QUERY_KEY } from '@/hooks/useCardStopConfirmation'
import type { CollateralReturnFailure } from '@/hooks/wallet/cardCollateralReturn'
import { cardBalanceDueCents, isRainBalanceKnown } from '@/utils/balance.utils'
import {
    rainApi,
    type RainCardFunding,
    type RainCardLimit,
    type RainCardOverview,
    type RainCardSummary,
} from '@/services/rain'
import type { StopAttempt } from '@/hooks/useCardStopConfirmation'

type CardAction = 'lock' | 'unlock' | 'cancel'

interface Props {
    overview: RainCardOverview
    card: RainCardSummary
    onPrev?: () => void
    /** Lock/cancel/unlock report their wallet stop here, to the page that outlives this screen. */
    onStopAttempt?: (attempt: StopAttempt | null) => void
    onCompleteVerification?: () => void
    verificationBusy?: boolean
    verificationError?: boolean
    statusWarning?: ReactNode
    onRetryBalance?: () => void
}

const COPIED_MESSAGE_KEY: Record<CopyableCardField, 'cardNumberCopied' | 'expiryCopied' | 'cvvCopied'> = {
    pan: 'cardNumberCopied',
    expiry: 'expiryCopied',
    cvv: 'cvvCopied',
}

// A dismissed passkey is not an error.
const RETURN_ERROR_KEY: Record<
    CollateralReturnFailure,
    'moveFailed' | 'movePending' | 'moveWait' | 'moveBalanceUnavailable' | 'moveBusy' | null
> = {
    'balance-unavailable': 'moveBalanceUnavailable',
    pending: 'movePending',
    cooldown: 'moveWait',
    cancelled: null,
    'account-changed': 'moveFailed',
    busy: 'moveBusy',
    failed: 'moveFailed',
}

const YourCardScreen: FC<Props> = ({
    overview,
    card,
    onPrev,
    onStopAttempt,
    onCompleteVerification,
    verificationBusy,
    verificationError,
    statusWarning,
    onRetryBalance,
}) => {
    const t = useTranslations('card.yourCard')
    const tCommon = useTranslations('common')
    const { setIsSupportModalOpen } = useModalsContext()
    const router = useRouter()
    const [autoRenewDismissed, setAutoRenewDismissed] = useState(false)
    const [action, setAction] = useState<CardAction | null>(null)
    // the lock sheet keeps its last mode through its close transition: read from
    // `action`, an unfreeze turned into "Block card?" as it closed (TASK-23923)
    const lockModeRef = useRef<'lock' | 'unlock'>('lock')
    if (action === 'lock' || action === 'unlock') lockModeRef.current = action
    const { revealed, isLoading: isRevealing, error: revealError, toggle } = useCardReveal({ cardId: card.id })
    const walletPlatform = useWalletPlatform()
    const walletLabel =
        walletPlatform === 'android' ? t('addToGoogleWallet') : walletPlatform === 'ios' ? t('addToAppleWallet') : null
    const walletAddedLabel =
        walletPlatform === 'android'
            ? t('addedToGoogleWallet')
            : walletPlatform === 'ios'
              ? t('addedToAppleWallet')
              : null
    const { triggerHaptic } = useAppHaptic()
    const toast = useToast()
    const { nativeAvailable, pushDisabled, alreadyInWallet, isChecking, isAdding, addToWallet } = usePushProvisioning({
        id: card.id,
        last4: card.last4,
    })
    const { returnCollateral, isReturning, lastError: lastReturnError } = useCardCollateralReturn()
    const { user } = useAuth()
    const userId = user?.user?.userId
    const { access: fundingAccess } = useCardFundingAccess()

    const handleAddToWallet = useCallback(async () => {
        if (isAdding) return
        const result = await addToWallet()
        if (result.canceled) return
        if (result.added || result.alreadyInWallet) {
            triggerHaptic()
            toast.success(walletAddedLabel ?? t('walletAddSuccess'))
        } else {
            toast.error(t('walletAddFailed'))
        }
    }, [isAdding, addToWallet, triggerHaptic, toast, t, walletAddedLabel])

    const showWalletControls = !isChecking && !alreadyInWallet
    const walletButton =
        !showWalletControls || !nativeAvailable || pushDisabled ? null : walletPlatform === 'android' ? (
            <GoogleWalletButton isAdding={isAdding} onClick={() => void handleAddToWallet()} />
        ) : walletPlatform === 'ios' ? (
            <AppleWalletRow isAdding={isAdding} onClick={() => void handleAddToWallet()} />
        ) : null

    // Offer manual instructions when push provisioning is unavailable.
    const manualWalletRow = showWalletControls && walletLabel && !walletButton && (
        <ListItem
            title={walletLabel}
            leading={<Icon name="wallet" size={24} />}
            chevron
            onClick={() => router.push('/card/add-to-wallet')}
        />
    )

    const isLocked = card.status === 'LOCKED'
    // Takes the wallet row's place, on the phone whose wallet refused. A frozen card keeps the row:
    // it cannot pay online either.
    const refusal =
        showWalletControls &&
        !isLocked &&
        walletPlatform === (card.walletRefusal?.wallet === 'google' ? 'android' : 'ios') &&
        card.walletRefusal
    // the limits page's own query: the row shows what that page will open on
    const { data: limits } = useQuery<RainCardLimit[]>({
        queryKey: [CARD_LIMITS_QUERY_KEY, card.id],
        queryFn: () => rainApi.getCardLimits(card.id),
        staleTime: 10_000,
    })
    const perTransactionLimit = limits?.find((l) => l.frequency === 'perAuthorization')?.amount
    const closeAction = () => setAction(null)
    const showAutoRenew = !autoRenewDismissed && shouldShowAutoRenewBanner(card.expiryMonth, card.expiryYear)
    const daysLeft = daysUntilExpiry(card.expiryMonth, card.expiryYear)
    const balanceDueCents = cardBalanceDueCents(overview.balance?.spendingPower)
    // On the existing card permission the card balance is topped up
    // automatically, so it is not offered back here. A managed account sees
    // what is left, and can move it once managed funding is ready.
    const isManaged = fundingAccess?.fundingMode === 'managed'
    const { data: funding } = useQuery<RainCardFunding>({
        queryKey: [RAIN_CARD_FUNDING_QUERY_KEY, userId],
        queryFn: () => rainApi.getCardFunding(),
        enabled: isManaged && !!userId,
        staleTime: 30_000,
        retry: false,
    })
    const collateralCents = isManaged ? Math.max(0, Math.floor(overview.balance?.spendingPower ?? 0)) : 0
    // Offered only on a fresh provider figure; the return reads it again anyway.
    const canMoveCollateral =
        collateralCents > 0 &&
        funding?.management.status === 'ready' &&
        isRainBalanceKnown(overview) &&
        !overview.balanceUnavailable
    const returnErrorKey = lastReturnError ? RETURN_ERROR_KEY[lastReturnError.kind] : null

    // Moves the card balance to this wallet. Never locks, cancels or grants.
    const handleMoveToWallet = useCallback(() => {
        if (isReturning) return
        void returnCollateral().catch(() => {
            // shown from `lastReturnError`
        })
    }, [isReturning, returnCollateral])

    const handleCopy = useCallback(
        (_value: string, field: CopyableCardField) => {
            triggerHaptic()
            toast.success(t(COPIED_MESSAGE_KEY[field]))
        },
        [triggerHaptic, toast, t]
    )

    return (
        <PageStack gap="6" data-testid="your-card-screen">
            <NavHeader title={t('navTitle')} onPrev={onPrev} />

            {revealError && <Callout priority="error">{revealError}</Callout>}

            {/* issuer line reads as the card's caption: inline gap XS/4 (design.md spacing) */}
            <div className="flex flex-col gap-1">
                <CardFace
                    last4={card.last4}
                    isLocked={isLocked}
                    revealed={revealed}
                    loading={isRevealing}
                    onToggleReveal={isLocked || isRevealing ? undefined : toggle}
                    onCopy={handleCopy}
                />
                <ProviderFinePrint providerId="third-national" label="cardProvider" />
            </div>

            <CardQuickControls
                isFrozen={isLocked}
                onPin={() => router.push('/card/pin')}
                onFreeze={() => {
                    posthog.capture(ANALYTICS_EVENTS.CARD_LOCK_OPENED, {
                        mode: isLocked ? 'unlock' : 'lock',
                    })
                    setAction(isLocked ? 'unlock' : 'lock')
                }}
            />

            {statusWarning}

            {onCompleteVerification && (
                <Button
                    variant="primary"
                    onClick={onCompleteVerification}
                    disabled={verificationBusy}
                    data-testid="card-verification-continue"
                >
                    {t('completeVerification')}
                </Button>
            )}
            {verificationError && <Callout priority="error">{tCommon('somethingWentWrong')}</Callout>}

            {/* Card payments come from the wallet; older collateral cannot pay them.
                The note and its action leave only once a refreshed read shows none. */}
            {collateralCents > 0 && (
                <Callout
                    priority="helper"
                    data-testid="card-collateral"
                    ctas={
                        canMoveCollateral
                            ? [
                                  {
                                      label: isReturning ? t('movingToWallet') : t('moveToWallet'),
                                      onClick: handleMoveToWallet,
                                  },
                              ]
                            : overview.balanceUnavailable && onRetryBalance
                              ? [{ label: tCommon('tryAgain'), onClick: onRetryBalance }]
                              : undefined
                    }
                >
                    {t('cardFundsCollateral', {
                        amount: `$${formatFiniteDisplay(collateralCents / 100, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })}`,
                    })}
                    {overview.balanceUnavailable && ` ${t('balanceUpdating')}`}
                </Callout>
            )}
            {overview.balanceUnavailable && overview.balance == null && (
                <Callout
                    priority="attention"
                    data-testid="card-balance-unavailable"
                    ctas={onRetryBalance ? [{ label: tCommon('tryAgain'), onClick: onRetryBalance }] : undefined}
                >
                    {t('balanceUnavailable')}
                </Callout>
            )}
            {returnErrorKey && (
                <Callout priority="error" data-testid="card-collateral-error">
                    {t(returnErrorKey)}
                </Callout>
            )}

            {showAutoRenew && (
                <Callout priority="attention" title={t('autoRenewTitle')} onDismiss={() => setAutoRenewDismissed(true)}>
                    {t('autoRenewBody', { days: daysLeft })}
                </Callout>
            )}

            {balanceDueCents > 0 && (
                <Callout
                    priority="attention"
                    title={t('balanceDueTitle', {
                        amount: `$${formatFiniteDisplay(balanceDueCents / 100, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })}`,
                    })}
                    ctas={[{ label: tCommon('contactSupport'), onClick: () => setIsSupportModalOpen(true) }]}
                >
                    {t('balanceDueBody')}
                </Callout>
            )}

            {refusal && (
                <WalletRefusal refusal={refusal} walletRow={walletButton ?? <ListGroup>{manualWalletRow}</ListGroup>} />
            )}

            <Section title={t('managementTitle')}>
                <ListGroup>
                    <ListItem
                        title={t('spendingLimit')}
                        leading={<Icon name="meter" size={24} />}
                        trailing={
                            perTransactionLimit != null ? (
                                <span className="text-body-m text-foreground-secondary">
                                    {`$${formatFiniteDisplay(perTransactionLimit / 100, 'en-US', { minimumFractionDigits: 0 })}`}
                                </span>
                            ) : undefined
                        }
                        chevron
                        onClick={() => router.push('/card/limit')}
                    />
                    {!refusal && manualWalletRow}
                </ListGroup>
            </Section>

            {!refusal && walletButton}

            <Callout priority="info" title={t('payAsCreditTitle')}>
                {t('payAsCreditBody')}
            </Callout>

            <Section title={t('redZone')}>
                <ListGroup>
                    <ListItem
                        title={t('cancelCard')}
                        leading={<Icon name="trash" size={24} />}
                        chevron
                        onClick={() => {
                            posthog.capture(ANALYTICS_EVENTS.CARD_CANCEL_OPENED)
                            setAction('cancel')
                        }}
                    />
                </ListGroup>
            </Section>

            <LockCardModal
                cardId={card.id}
                mode={lockModeRef.current}
                isOpen={action === 'lock' || action === 'unlock'}
                onClose={closeAction}
                onStopAttempt={onStopAttempt}
            />
            <CancelCardModal
                cardId={card.id}
                isOpen={action === 'cancel'}
                onClose={closeAction}
                onStopAttempt={onStopAttempt}
            />
        </PageStack>
    )
}

export default YourCardScreen
