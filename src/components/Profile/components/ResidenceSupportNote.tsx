'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import MoreInfo from '@/components/Global/MoreInfo'
import { useModalsContextOptional } from '@/context/ModalsContext'
import { localizedCountryName } from '@/utils/country-name.utils'

/**
 * The residence the verification provider approved, and the one way to change it: support.
 * The tooltip holds only the "why" detail; the line above it stands alone.
 */
export default function ResidenceSupportNote({ country }: { country: string }) {
    const t = useTranslations('profile.unlockPayments.residence')
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const modals = useModalsContextOptional()

    return (
        <div className="flex w-full flex-col items-center gap-3 text-center" data-testid="residence-support-note">
            <p className="text-heading-xs" data-testid="residence-approved-country">
                {localizedCountryName(locale, country, country)}
            </p>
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
                    // English on purpose: it is for the support agent, not the user
                    onClick={() => modals.openSupportWithMessage('Residence change request')}
                >
                    {tCommon('contactSupport')}
                </Button>
            )}
        </div>
    )
}
