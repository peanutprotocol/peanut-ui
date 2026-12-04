'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import MoreInfo from '@/components/Global/MoreInfo'
import { useModalsContextOptional } from '@/context/ModalsContext'
import { localizedCountryName } from '@/utils/country-name.utils'
import type { ResidenceMove } from '@/utils/residence-profile'

/** English on purpose: the prefill is for the support agent, not the user. */
const SUPPORT_PREFILL: Record<ResidenceMove['state'] | 'none', string> = {
    none: 'Residence change request',
    in_review: 'Residence change under review',
    refused: 'Residence change not approved',
}

/**
 * The residence the verification provider approved, the move support opened (under review or refused),
 * and the one way to change it: support. The tooltip holds only the "why" detail; the line above it
 * stands alone. `country` is null when the approval is not on record (missing, ended).
 */
export default function ResidenceSupportNote({
    country,
    move = null,
}: {
    country: string | null
    move?: ResidenceMove | null
}) {
    const t = useTranslations('profile.unlockPayments.residence')
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const modals = useModalsContextOptional()

    return (
        <div className="flex w-full flex-col items-center gap-3 text-center" data-testid="residence-support-note">
            {country && (
                <p className="text-heading-xs" data-testid="residence-approved-country">
                    {localizedCountryName(locale, country, country)}
                </p>
            )}
            {move && (
                <p className="text-body-s" data-testid="residence-move">
                    {t(move.state === 'in_review' ? 'moveInReview' : 'moveRefused', {
                        country: localizedCountryName(locale, move.country, move.country),
                    })}
                </p>
            )}
            <p className="text-body-s">
                {t('supportLine')}{' '}
                <span className="inline-flex align-middle">
                    <MoreInfo text={t('supportWhy')} aria-label={t('supportWhyLabel')} />
                </span>
            </p>
            {modals && (
                <Button
                    variant="primary"
                    shadowSize="4"
                    className="mt-1 w-full justify-center"
                    onClick={() => modals.openSupportWithMessage(SUPPORT_PREFILL[move?.state ?? 'none'])}
                >
                    {tCommon('contactSupport')}
                </Button>
            )}
        </div>
    )
}
