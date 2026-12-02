'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import type { InformationRequestItem } from '@/services/information-requests.types'
import { useTranslations } from 'next-intl'

/**
 * The last step: every answer at a glance, each row back to its step, and the one send. The answers go
 * to our provider as the user wrote them (R13).
 */
export function RequestSendStep({
    items,
    texts,
    files,
    sending,
    failed,
    onEdit,
    onBack,
    onSend,
}: {
    items: readonly InformationRequestItem[]
    texts: Readonly<Record<string, string>>
    files: Readonly<Record<string, readonly File[]>>
    sending: boolean
    failed: boolean
    onEdit: (index: number) => void
    onBack: () => void
    onSend: () => void
}) {
    const t = useTranslations('informationRequest')
    const tRoot = useTranslations()
    // the answer as typed, then the files by name
    const summary = (item: InformationRequestItem) =>
        [
            item.answerKinds.includes('text') ? texts[item.id]?.trim() : undefined,
            ...(item.answerKinds.includes('document') ? (files[item.id] ?? []).map((file) => file.name) : []),
        ]
            .filter(Boolean)
            .join(', ')
    return (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onBack} />
            <div className="flex flex-col gap-6" data-testid="information-request-send-step">
                <TitleBlock title={t('sendTitle')} description={t('sendBody')} size="s" />
                <ListGroup>
                    {items.map((item, index) => (
                        <ListItem
                            key={item.id}
                            title={t(`templates.${item.template}`)}
                            body={summary(item)}
                            truncate
                            chevron
                            onClick={() => onEdit(index)}
                        />
                    ))}
                </ListGroup>
            </div>
            <PageStack.Footer>
                {failed && <Callout priority="error">{t('sendFailed')}</Callout>}
                <Button
                    variant="primary"
                    className="w-full"
                    loading={sending}
                    disabled={sending}
                    onClick={onSend}
                    data-testid="information-request-send"
                >
                    {failed ? tRoot('common.tryAgain') : t('send')}
                </Button>
            </PageStack.Footer>
        </PageStack>
    )
}
