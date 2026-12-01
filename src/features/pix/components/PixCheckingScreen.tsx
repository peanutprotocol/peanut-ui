'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import NavHeader from '@/components/Global/NavHeader'
import ProcessingScreen from '@/components/Global/ProcessingScreen'
import { useAuth } from '@/context/authContext'
import { useModalsContext } from '@/context/ModalsContext'
import { buildContactSupportMessage } from '@/utils/contact-support.utils'

/** How long the check spins before the screen offers a way out. */
export const PIX_CHECK_SLOW_MS = 20_000

/**
 * The wait while the payment partner checks the user for Pix. Past PIX_CHECK_SLOW_MS it says so, with a
 * retry and support: blind QA (release 171, rafael 53) watched it spin for 30 s with nothing to tap but Back.
 */
export function PixCheckingScreen({
    title,
    onBack,
    onRetry,
}: {
    title: string
    onBack: () => void
    onRetry: () => void
}) {
    const t = useTranslations()
    const { openSupportWithMessage } = useModalsContext()
    const { user } = useAuth()
    const [slow, setSlow] = useState(false)
    // each retry waits its own full time before it shows the slow state again
    const [attempt, setAttempt] = useState(0)
    useEffect(() => {
        setSlow(false)
        const timer = setTimeout(() => setSlow(true), PIX_CHECK_SLOW_MS)
        return () => clearTimeout(timer)
    }, [attempt])

    return (
        <PageStack>
            <NavHeader title={title} onPrev={onBack} />
            <PageStack.Center>
                {slow ? (
                    <EmptyState
                        icon="clock"
                        iconColor="yellow"
                        title={t('pix.setup.slowTitle')}
                        description={t('pix.setup.slowDescription')}
                        cta={
                            <div className="mt-4 flex w-full flex-col gap-3">
                                <Button
                                    variant="primary"
                                    className="w-full"
                                    onClick={() => {
                                        setAttempt((count) => count + 1)
                                        onRetry()
                                    }}
                                >
                                    {t('common.tryAgain')}
                                </Button>
                                <Button
                                    variant="secondary"
                                    className="w-full"
                                    onClick={() =>
                                        openSupportWithMessage(
                                            buildContactSupportMessage({ userId: user?.user?.userId })
                                        )
                                    }
                                >
                                    {t('common.contactSupport')}
                                </Button>
                            </div>
                        }
                    />
                ) : (
                    <ProcessingScreen
                        title={t('loadingStates.gettingKycStatus')}
                        description={t('pix.setup.reviewing')}
                    />
                )}
            </PageStack.Center>
        </PageStack>
    )
}
