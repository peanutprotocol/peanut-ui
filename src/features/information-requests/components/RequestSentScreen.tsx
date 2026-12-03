'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { ScreenMark } from '@/components/0_Bruddle/ScreenMark'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import { useTranslations } from 'next-intl'

/**
 * After the send: the provider reviews the answers. Every row of the account now reads Under review;
 * this screen says the same in the drawer's words. Done leaves the finished flow without a way back into it.
 */
export function RequestSentScreen({ onDone }: { onDone: () => void }) {
    const t = useTranslations('informationRequest')
    const tRoot = useTranslations()
    return (
        <PageStack>
            <NavHeader title={t('title')} hideBackBtn />
            <PageStack.Center className="items-center text-center" data-testid="information-request-sent">
                <ScreenMark icon="check" />
                <TitleBlock align="center" size="s" title={t('sentTitle')} description={t('sentBody')} />
                <Button variant="primary" className="w-full" onClick={onDone}>
                    {tRoot('common.done')}
                </Button>
            </PageStack.Center>
        </PageStack>
    )
}
