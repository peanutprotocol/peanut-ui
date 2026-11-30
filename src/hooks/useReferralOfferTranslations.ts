'use client'

import { useTranslations } from 'next-intl'
import { REFERRAL_V3_IOS_SHOWS_MONEY } from '@/constants/referral-v3.consts'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'

type Namespace = NonNullable<Parameters<typeof useTranslations>[0]>

/**
 * Translations for the referral offer strings. iOS reads their `iosCopy`
 * (points) twin until the store allows money copy there (guess, konrad q4).
 */
export function useReferralOfferTranslations<N extends Namespace>(namespace: N) {
    const web = useTranslations(namespace)
    const app = useAppTranslations(namespace)
    return REFERRAL_V3_IOS_SHOWS_MONEY ? web : app
}
