'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import NavHeader from '@/components/Global/NavHeader'
import { useKycControl } from '@/features/paperwork-verification/analytics'

/**
 * The card is closed for the person's document (TASK-26372). An ID issued where they live does open a card, so the
 * screen says which one. The ID check stays a quiet choice, with what it costs said beside it: many hold no such ID.
 */
export function CardClosedScreen({
    onBack,
    onUseAnotherId,
    error,
}: {
    onBack: () => void
    onUseAnotherId: () => void
    /** why the ID check did not start */
    error?: string | null
}) {
    const t = useTranslations('card')
    const tCommon = useTranslations('common')
    const { track } = useKycControl('card-status', 'kyc_status')
    return (
        <PageStack>
            <NavHeader
                title={t('navAddCard')}
                onPrev={() => {
                    track('back', 'tap')
                    onBack()
                }}
            />
            <PageStack.Center>
                <div data-testid="card-closed">
                    <CenteredStatusCard
                        title={t('status.documentClosedTitle')}
                        description={t('status.documentClosedBody')}
                        tone="neutral"
                        mascot={false}
                    >
                        <Button
                            variant="primary"
                            className="w-full"
                            onClick={() => {
                                track('got_it', 'tap')
                                onBack()
                            }}
                        >
                            {tCommon('gotIt')}
                        </Button>
                        <div className="mt-2 flex flex-col items-center gap-2">
                            <LinkButton
                                onClick={() => {
                                    track('id_check', 'tap')
                                    onUseAnotherId()
                                }}
                            >
                                {t('status.documentClosedOtherId')}
                            </LinkButton>
                            <p className="text-body-xs text-foreground-secondary">
                                {t('status.documentClosedOtherIdNote')}
                            </p>
                        </div>
                        {error && (
                            <Callout priority="error" className="w-full text-left">
                                {error}
                            </Callout>
                        )}
                    </CenteredStatusCard>
                </div>
            </PageStack.Center>
        </PageStack>
    )
}
