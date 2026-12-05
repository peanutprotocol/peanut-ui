'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import { useTranslations } from 'next-intl'

/**
 * The request when there is nothing to answer here: it has closed, its questions are not ready yet, the
 * read failed, or the provider's system refused the answers before any review (only support can finish it).
 * The flow's one title stays.
 */
export function RequestStatusScreen({
    kind,
    onLeave,
    onRetry,
    onContactSupport,
}: {
    kind: 'closed' | 'preparing' | 'read_failed' | 'refused'
    onLeave: () => void
    onRetry: () => void
    onContactSupport?: () => void
}) {
    const t = useTranslations('informationRequest')
    const tRoot = useTranslations()
    return (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onLeave} />
            <PageStack.Center data-testid={`information-request-status-${kind}`}>
                {kind === 'refused' ? (
                    <>
                        <TitleBlock align="center" size="s" title={t('refusedTitle')} description={t('refusedBody')} />
                        <Button variant="primary" className="w-full" onClick={onContactSupport}>
                            {tRoot('common.contactSupport')}
                        </Button>
                    </>
                ) : kind === 'read_failed' ? (
                    <>
                        <Callout priority="error">{t('readFailed')}</Callout>
                        <Button variant="primary" className="w-full" onClick={onRetry}>
                            {tRoot('common.tryAgain')}
                        </Button>
                    </>
                ) : (
                    <>
                        <TitleBlock
                            align="center"
                            size="s"
                            title={kind === 'closed' ? t('closed') : t('needed')}
                            description={
                                kind === 'preparing' ? tRoot('kyc.progress.accountReviewNotification') : undefined
                            }
                        />
                        <Button variant="primary" className="w-full" onClick={onLeave}>
                            {tRoot('common.done')}
                        </Button>
                    </>
                )}
            </PageStack.Center>
        </PageStack>
    )
}
