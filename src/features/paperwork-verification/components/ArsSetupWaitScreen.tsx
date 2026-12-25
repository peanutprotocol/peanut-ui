'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { CRYPTO_ADD_MONEY_PATH } from '@/features/add-money/workingRoute'
import { useKycControl } from '../analytics'
import { VerifyFooter, VerifyHeroLayout } from './VerifyLayout'

/** The wait for a peso account: the loader first, then a screen with a way on. The flow opens by itself either way. */
export function ArsSetupWaitScreen({
    loader,
    takingLong,
    addingMoney,
    onBack,
}: {
    /** The screen for the first part of the wait. */
    loader: ReactNode
    takingLong: boolean
    /** Only a user who is adding money is offered crypto instead. */
    addingMoney: boolean
    onBack: () => void
}) {
    const t = useTranslations()
    // the same screen id as the screen this one replaced, so its taps stay on one line in the reports
    const controls = useKycControl('feature-ready', 'kyc_status')
    const description =
        // Chinese puts no space after a full stop
        `${t('verification.late.body')} ${t('kyc.paperworkVerification.addLater.doneDescription.local')}`.replace(
            '。 ',
            '。'
        )
    return (
        <>
            {/* mounted with the loader and filled when the wait runs long, so a screen reader hears the change */}
            <span role="status" className="sr-only">
                {takingLong && description}
            </span>
            {takingLong ? (
                <VerifyHeroLayout
                    statusTone="pending"
                    screenId="feature-ready"
                    pose="thinking"
                    onBack={onBack}
                    title={t('kyc.paperworkVerification.activation.settingUpTitle', { currency: 'ARS' })}
                    description={description}
                    footer={
                        <VerifyFooter
                            actions={
                                <>
                                    {addingMoney && (
                                        <Button
                                            href={CRYPTO_ADD_MONEY_PATH}
                                            shadowSize="4"
                                            className="w-full"
                                            onClick={() => controls.track('other_ways', 'tap')}
                                            data-testid="ars-setup-wait-crypto"
                                        >
                                            {t('addMoney.workingRoute.primary', { kind: 'crypto' })}
                                        </Button>
                                    )}
                                    <Button
                                        href="/home"
                                        variant={addingMoney ? 'secondary' : 'primary'}
                                        shadowSize="4"
                                        className="w-full"
                                        onClick={() => controls.track('home', 'tap')}
                                        data-testid="ars-setup-wait-home"
                                    >
                                        {t('common.goToHome')}
                                    </Button>
                                </>
                            }
                        />
                    }
                />
            ) : (
                loader
            )}
        </>
    )
}
