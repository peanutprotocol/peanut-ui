'use client'

import { usePathname } from 'next/navigation'
import { isSameRoute } from '@/constants/routes'
import { useGeoLocation } from '@/hooks/useGeoLocation'
import { useResidenceRestrictions } from '@/hooks/useResidenceRestrictions'
import { bankingUnavailable, qrRelevant, selectFirstPaymentRoute } from '@/features/attention/onboarding.generated'
import { useAuth } from '@/context/authContext'
import { useWallet } from '@/hooks/wallet/useWallet'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useRainCardOverview } from '@/hooks/useRainCardOverview'
import { useCardSurfaceAccess } from '@/hooks/useCardSurfaceAccess'
import { useCardInfo } from '@/hooks/useCardInfo'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { CARD_PROMOTION_DISABLED_FLAG } from '@/constants/card-flags.consts'
import { useFeatureFlags } from '@/hooks/useFeatureFlag'
import { type OnboardingState, canAlreadyTransact, holdsMoney, resolveOnboarding } from '@/utils/activation-step.utils'
import { qrPayIsAPath, selectQrKycGate } from '@/features/payments/flows/qr-pay/qrKycGate.utils'
import { useMemo } from 'react'

interface ActivationStatus {
    geoCountry: string | null
    promoteQr: boolean
    cardRefused: boolean
    /**
     * API activation (Lexicon v2): ≥1 card spend or QR pay on Mercado Pago/Pix.
     * Gates Rewards and referral UI. If the API omits it, false.
     */
    isActivated: boolean
    /** timestamp of activation, null if not yet activated */
    activatedAt: string | null
    /** the Home checklist rows and the first open step (utils/activation-step.utils.ts) */
    onboarding: OnboardingState
    /** every checklist row is done: Home leaves the checklist for the carousel */
    isOnboardingComplete: boolean
    /** true while user data is still loading */
    isLoading: boolean
}

/**
 * Home onboarding: Create account ✓ · Verify identity · Add money · First
 * payment. The rules live in resolveOnboarding; this hook only gathers
 * the inputs, all from data Home already loads (/users/me, the wallet balance,
 * the card overview).
 */
export function useActivationStatus(): ActivationStatus {
    const { user } = useAuth()
    const isHomeRoute = isSameRoute(usePathname(), '/home')
    const { countryCode: geoCountry } = useGeoLocation({ enabled: isHomeRoute })
    const residence = user?.residence?.verified?.country ?? user?.residence?.declared?.country
    const restrictions = useResidenceRestrictions()
    const { balance, isFetchingBalance } = useWallet()
    const { capabilities, rails, nextActions, isLoading: isLoadingCapabilities } = useCapabilities()
    const cardOfferedByResidence = capabilities.features?.card?.offered ?? !restrictions.card
    const explicitQrChoice = user?.signupPreferences?.paymentChannel === 'qr' && cardOfferedByResidence
    const { status: identityStatus, isRegionRestricted, isTerminalFailure } = useIdentityVerification()
    // The API opens a first ID check for these residents only after a QR scan (api#2653), so Home must not
    // send them to one because of where they are now. Like the API, it leaves alone anyone a partner already
    // approved, and anyone who declared a second residence.
    const firstCheckNeedsScan =
        identityStatus === 'not_started' &&
        restrictions.banking &&
        restrictions.card &&
        !user?.residence?.declared?.secondCountry &&
        !canAlreadyTransact(rails, user?.user?.isActivated ?? false)
    const promoteQr = firstCheckNeedsScan ? qrRelevant(residence) : qrRelevant(residence, geoCountry, explicitQrChoice)
    const { overview } = useRainCardOverview()
    const { canSpendPathViaCard, holdsCardOrApplication, hasIssuedCard } = useCardSurfaceAccess()
    const cardRefused =
        !hasIssuedCard &&
        (restrictions.card || (!holdsCardOrApplication && capabilities.features?.card?.state === 'refused'))
    const { cardInfo, error: cardInfoError } = useCardInfo()

    const isLoading = !user || isFetchingBalance
    const cardPromotionDisabled = useFeatureFlags()(CARD_PROMOTION_DISABLED_FLAG)

    const derived = useMemo(() => {
        const isActivated = user?.user?.isActivated ?? false
        // Card eligibility is known once card info answered, or when a held card
        // settles it. Loading is unknown, never "no card": the row holds its
        // place so the arm does not flash. A failed request (retries spent)
        // settles as no card, so the row falls back to the QR answer instead
        // of a placeholder that never resolves.
        // The Home card-prompt flag mutes every card arm; the QR path stands.
        const canSpendViaCard =
            cardPromotionDisabled || cardRefused
                ? false
                : canSpendPathViaCard || (cardInfo !== undefined || cardInfoError ? false : undefined)
        // QR asks the same gate the QR pay page uses, so the two never disagree.
        const qrGate = selectQrKycGate({
            isLoading: isLoadingCapabilities || !user,
            features: capabilities.features,
            nextActions,
            rails,
        })
        const firstPaymentRoute = selectFirstPaymentRoute({
            canSpendViaCard,
            canPayQr: promoteQr && qrPayIsAPath(qrGate.kycGateState),
        })
        const onboarding = resolveOnboarding({
            identity: {
                status: user?.user ? identityStatus : undefined,
                isTerminalFailure,
                isRegionRestricted,
                canTransact: canAlreadyTransact(rails, isActivated),
            },
            milestone: user?.user?.activationMilestone,
            isActivated,
            holdsMoney: holdsMoney(balance, overview?.balance),
            firstPaymentRoute,
            cardHeld: holdsCardOrApplication,
            bankingUnavailable: bankingUnavailable(restrictions.banking, capabilities.features?.bank?.state, rails),
        })
        return {
            isActivated,
            activatedAt: user?.user?.activatedAt ?? null,
            onboarding,
            isOnboardingComplete: onboarding.step === 'completed',
        }
    }, [
        user,
        identityStatus,
        isRegionRestricted,
        isTerminalFailure,
        balance,
        overview?.balance,
        canSpendPathViaCard,
        promoteQr,
        cardRefused,
        restrictions.banking,
        cardPromotionDisabled,
        holdsCardOrApplication,
        cardInfo,
        cardInfoError,
        rails,
        isLoadingCapabilities,
        capabilities.features,
        nextActions,
    ])

    return { ...derived, isLoading, geoCountry, promoteQr, cardRefused }
}
