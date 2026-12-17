import { PROVIDERS } from '@/constants/providers.consts'
import type { Locale as MarketingLocale } from '@/i18n/types'

export interface CardTermsLinks {
    eSign: string
    issuerPrivacy: string
    cardTermsUs: string
    cardTermsInternational: string
    accountOpeningPrivacy: string
}

/**
 * Legal document links for the Peanut Card (US vs international cardholders
 * accept different card-terms documents). Marketing pages are locale-routed
 * and fall back to English prose when a legal doc has no translation yet, so
 * linking the user's own locale is always safe.
 */
export function cardTermsLinksFor(locale: MarketingLocale): CardTermsLinks {
    return {
        eSign: `https://peanut.me/${locale}/card-esign`,
        // the registry always carries Third National's policy; the card terms test pins it
        issuerPrivacy: PROVIDERS['third-national'].privacyUrl!,
        cardTermsUs: `https://peanut.me/${locale}/card-terms-us`,
        cardTermsInternational: `https://peanut.me/${locale}/card-terms-international`,
        accountOpeningPrivacy: `https://peanut.me/${locale}/card-privacy`,
    }
}
