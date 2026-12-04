'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import Card from '@/components/Global/Card'
import type { HomeAccount } from '@/features/home/homeVerification'
import { useTranslations } from 'next-intl'

/**
 * Home's card for a bank account Bridge refused over the postal code (`postalStepCard`): the account,
 * why, and "Correct postal code". The caller's account step opens the correction.
 */
export function PostalStepCard({ account, onCorrect }: { account: HomeAccount; onCorrect: () => void }) {
    const t = useTranslations()
    return (
        <Card position="solo" className="p-0" data-testid="home-postal-step">
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-6">
                <IconBubble {...CONCEPT_ICONS.bank} />
                <div className="w-full text-center">
                    <div className="text-heading-card">
                        {t('verification.drawers.accountName', { currency: account.currency })}
                    </div>
                    <div className="text-body-s text-foreground-secondary">
                        {t('identity.reasons.invalid_bank_postal_code')}
                    </div>
                </div>
                <Button
                    variant="primary"
                    shadowSize="4"
                    className="mt-2 w-full"
                    onClick={onCorrect}
                    data-testid="home-correct-bank-postal-code"
                >
                    {t('depositAccounts.postalCorrection.title')}
                </Button>
            </div>
        </Card>
    )
}
