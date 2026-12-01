'use client'

import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { IDENTITY_REGION_RESTRICTED_CODE } from '@/constants/kyc.consts'
import { type BlockedCardKind, blockedCardCtaId } from '@/utils/home-carousel.utils'
import { type OnboardingState } from '@/utils/activation-step.utils'
import { useMemo } from 'react'

/** dismissal-key code for a final ID-check decision the API gave no reason code for */
const IDENTITY_FAILED_CODE = 'identity_failed'

/**
 * The one card that replaces the Home checklist, and its dismissal key, so the attention manager and
 * ActivationCTAs agree on what "Hide" hides. Only the ID check closes the list (TASK-25133, spec 6.1
 * rule 3): a refused residence, or a final decision on the documents. Every other state, a provider
 * rejection included, stays on the row of its step.
 */
export function useBlockedCard(onboarding: OnboardingState) {
    const { isRegionRestricted, identity } = useIdentityVerification()
    // The ID check ended on a final decision and the user moves money nowhere
    // (resolveOnboarding reads an enabled rail as done): the Verify row can
    // never finish, so the refusal card with contact support takes the
    // checklist's place, as the region card does.
    const hasIdentityFailure = onboarding.verify === 'failed' && !isRegionRestricted && !onboarding.firstPaymentDone
    const identityFailureCode = identity.reason?.code ?? IDENTITY_FAILED_CODE
    const blockedCard = useMemo((): { kind: BlockedCardKind; reasonCode: string | null; ctaId: string } | null => {
        const card = (kind: BlockedCardKind, reasonCode: string | null) => ({
            kind,
            reasonCode,
            ctaId: blockedCardCtaId(kind, reasonCode),
        })
        if (isRegionRestricted) return card('region-restricted', IDENTITY_REGION_RESTRICTED_CODE)
        if (hasIdentityFailure) return card('verification-issue', identityFailureCode)
        return null
    }, [isRegionRestricted, hasIdentityFailure, identityFailureCode])

    return { blockedCard, hasIdentityFailure }
}
