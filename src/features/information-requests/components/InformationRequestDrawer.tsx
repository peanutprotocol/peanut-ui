'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { ProviderRow } from '@/components/Provider/ProviderRow'
import { DrawerStatusHeader } from '@/features/verification/components/DrawerStatusHeader'
import type { InformationRequestSummary } from '@/services/information-requests.types'
import type { ProviderId } from '@/types/provider.types'
import { useTranslations } from 'next-intl'
import { useDeadlineLine } from '../useDeadlineLine'

/**
 * One account held by a provider's request for more information (mono projects/bridge-rfis.md 3.4): while
 * the words wait for approval it reads Under review and says we notify the user; once approved it reads
 * Action needed, with the deadline, what happens without an answer, and the questions behind Continue.
 * Once answered, the account drawer's own review sentence takes over.
 */
export function InformationRequestDrawer({
    open,
    onClose,
    title,
    request,
    providerId,
    onAnswer,
}: {
    open: boolean
    onClose: () => void
    title: string
    request: InformationRequestSummary & { state: 'preparing' | 'open' }
    providerId: ProviderId
    onAnswer: () => void
}) {
    const t = useTranslations('informationRequest')
    const tRoot = useTranslations()
    const deadline = useDeadlineLine(request.state === 'open' ? request : undefined)
    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="verification-account-drawer">
                    <DrawerStatusHeader
                        title={title}
                        word={request.state === 'open' ? 'action_needed' : 'under_review'}
                    />
                    <p className="text-body-m text-foreground-primary">
                        {request.state === 'open'
                            ? t('needed')
                            : `${t('needed')} ${tRoot('kyc.progress.accountReviewNotification')}`}
                    </p>
                    {deadline && (
                        <p className="text-body-m text-foreground-primary" data-testid="information-request-deadline">
                            {deadline}
                        </p>
                    )}
                    <Card position="solo" className="px-4 py-0">
                        <ProviderRow label="accountProvider" providerId={providerId} nested />
                    </Card>
                    {request.state === 'open' ? (
                        <>
                            <Button variant="primary" className="w-full" onClick={onAnswer}>
                                {tRoot('verification.drawers.stepCta')}
                            </Button>
                            <div className="mt-2 flex justify-center">
                                <LinkButton onClick={onClose}>{tRoot('verification.drawers.notNow')}</LinkButton>
                            </div>
                        </>
                    ) : (
                        <Button variant="primary" className="w-full" onClick={onClose}>
                            {tRoot('common.gotIt')}
                        </Button>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
