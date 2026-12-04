'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/context/authContext'
import { RESIDENCE_CHANGE_HREF } from '@/features/paperwork-verification/paperworkVerification.utils'
import { withReturnTo } from '@/utils/return-to.utils'
import { approvedResidenceCountry } from '@/utils/residence-profile'

/**
 * The one way every screen sends a user to their residence. The destination is the residence drawer on
 * Verification: it shows the support note for a user with an approved residence and the declaration
 * editor for anyone else, so a door only picks its label.
 */
export function useResidenceDoor() {
    const router = useRouter()
    const { user } = useAuth()
    const t = useTranslations('depositAccounts.details')
    const approved = approvedResidenceCountry(user?.residence) !== null

    const open = useCallback(
        (returnTo?: string) =>
            router.push(returnTo ? withReturnTo(RESIDENCE_CHANGE_HREF, returnTo) : RESIDENCE_CHANGE_HREF),
        [router]
    )

    return { label: approved ? t('residenceChangeCta') : t('residenceCta'), open }
}
