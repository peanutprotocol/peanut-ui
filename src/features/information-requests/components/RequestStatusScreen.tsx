'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import { useTranslations } from 'next-intl'

/**
 * The request when there is nothing to answer here: it has closed, its questions are not ready yet, or the
 * read failed. The flow's one title stays; the sentences are the drawer's.
 */
export function RequestStatusScreen({
    kind,
    onLeave,
    onRetry,
}: {
    kind: 'closed' | 'preparing' | 'read_failed'
    onLeave: () => void
    onRetry: () => void
}) {
    const t = useTranslations('informationRequest')
    const tRoot = useTranslations()
    return (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onLeave} />
            <PageStack.Center data-testid={`information-request-status-${kind}`}>
                {kind === 'read_failed' ? (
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
