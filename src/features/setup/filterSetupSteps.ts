import type { ISetupStep, ScreenId } from '@/components/Setup/Setup.types'
import { deriveResidenceRestrictionsFrom } from '@/hooks/useResidenceRestrictions'
import type { ResidenceRestrictionSets } from '@/hooks/useResidenceRestrictionSets'

/** Sell screens between Welcome and residence: accounts, then the card. */
export const SETUP_FEATURE_SCREENS: readonly ScreenId[] = ['advantage-fees', 'advantage-card']

/**
 * The sell screens to show for the country the signup expects. They come before the
 * residence question, so the country is the signals' suggestion (the one Residence
 * prefills), not the answer. With no suggestion both show: hiding a product the person
 * may have is worse than showing one the payment plan later says is not offered.
 */
export function setupFeatureScreensForCountry(
    restrictions: ResidenceRestrictionSets | null,
    country: string | null
): readonly ScreenId[] {
    const code = country?.trim().toUpperCase()
    if (!code) return SETUP_FEATURE_SCREENS
    if (!restrictions) return []
    const restrictionsForCountry = deriveResidenceRestrictionsFrom(restrictions, code)
    return SETUP_FEATURE_SCREENS.filter((id) =>
        id === 'advantage-fees' ? !restrictionsForCountry.banking : !restrictionsForCountry.card
    )
}

export function filterSetupStepsForCountry(
    steps: ISetupStep[],
    restrictions: ResidenceRestrictionSets | null,
    country: string | null
) {
    const selected = setupFeatureScreensForCountry(restrictions, country)
    return steps.filter((step) => !SETUP_FEATURE_SCREENS.includes(step.screenId) || selected.includes(step.screenId))
}

/**
 * Every sign-up keeps the invite step, an invited one too: it shows the inviter from the
 * invite link and the friend's offer (referral v3, TASK-25479). Only an inviter already on
 * the account removes it.
 */
export function filterSetupStepsForInvite(steps: ISetupStep[], inviterOnAccount: boolean) {
    return inviterOnAccount ? steps.filter((step) => step.screenId !== 'invite') : steps
}
