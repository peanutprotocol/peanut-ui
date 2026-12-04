'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/context/authContext'
import { RESIDENCE_CHANGE_HREF } from '@/features/paperwork-verification/paperworkVerification.utils'
import { withReturnTo } from '@/utils/return-to.utils'
import { residenceSupportOnly } from '@/utils/residence-profile'

/**
 * The one way every screen sends a user to their residence. The destination is the residence drawer on
 * Verification: it shows the support note for a user whose residence only support changes and the
 * declaration editor for anyone else, so a door only picks its label.
 */
export function useResidenceDoor() {
    const router = useRouter()
    const { user } = useAuth()
    const t = useTranslations('depositAccounts.details')
    const supportOnly = residenceSupportOnly(user?.residence)

    const open = useCallback(
        (returnTo?: string) =>
            router.push(returnTo ? withReturnTo(RESIDENCE_CHANGE_HREF, returnTo) : RESIDENCE_CHANGE_HREF),
        [router]
    )

    return { label: supportOnly ? t('residenceChangeCta') : t('residenceCta'), open }
}
