'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { FieldError } from '@/components/0_Bruddle/FieldError'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import type { InformationRequestItem } from '@/services/information-requests.types'
import { useTranslations } from 'next-intl'
import { filesOverRequestLimit, itemAnswered, type SendStatus } from '../requestFlow'

/**
 * The last step: every answer at a glance, each row back to its step, and the one send. The answers go
 * to our provider as the user wrote them (R13). After an unknown outcome the screen checks before it
 * offers another send. A line that said "as you wrote them" was cut for the word budget (Aleks, 2 Dec).
 */
export function RequestSendScreen({
    items,
    texts,
    files,
    status,
    busy,
    onEdit,
    onBack,
    onSend,
    onCheckAgain,
    onContactSupport,
}: {
    items: readonly InformationRequestItem[]
    texts: Readonly<Record<string, string>>
    files: Readonly<Record<string, readonly File[]>>
    status: SendStatus
    busy: boolean
    onEdit: (index: number) => void
    onBack: () => void
    onSend: () => void
    onCheckAgain: () => void
    onContactSupport: () => void
}) {
    const t = useTranslations('informationRequest')
    const tRoot = useTranslations()
    const itemFiles = (item: InformationRequestItem) => files[item.id] ?? []
    // the answer as typed, then the files by name; an item the questions gained since reads "No answer yet"
    const summary = (item: InformationRequestItem) =>
        itemAnswered(item, texts[item.id], itemFiles(item))
            ? [
                  item.answerKinds.includes('text') ? texts[item.id]?.trim() : undefined,
                  ...(item.answerKinds.includes('document') ? itemFiles(item).map((file) => file.name) : []),
              ]
                  .filter(Boolean)
                  .join(', ')
            : t('noAnswer')
    const complete = items.every((item) => itemAnswered(item, texts[item.id], itemFiles(item)))
    const tooLarge = filesOverRequestLimit(files)
    const unknown = status.kind === 'checking' || status.kind === 'check_failed'

    const action =
        status.kind === 'refused'
            ? { label: tRoot('common.contactSupport'), onClick: onContactSupport, disabled: false }
            : status.kind === 'check_failed'
              ? { label: tRoot('common.tryAgain'), onClick: onCheckAgain, disabled: false }
              : {
                    label: status.kind === 'failed' ? tRoot('common.tryAgain') : t('send'),
                    onClick: onSend,
                    disabled: !complete || tooLarge,
                }

    return (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onBack} />
            <div className="flex flex-col gap-6" data-testid="information-request-send-step">
                <TitleBlock title={t('sendTitle')} size="s" />
                <div className="flex flex-col gap-1">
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
                    {tooLarge && <FieldError>{t('requestTooLarge')}</FieldError>}
                </div>
            </div>
            <PageStack.Footer>
                {unknown && (
                    <Callout priority="info" data-testid="information-request-checking">
                        {t('checking')}
                    </Callout>
                )}
                {status.kind === 'failed' && (
                    <Callout priority="error" data-testid="information-request-send-failed">
                        {t('sendFailed')}
                    </Callout>
                )}
                {status.kind === 'refused' && (
                    <Callout priority="error" data-testid="information-request-refused">
                        {t('refused')}
                    </Callout>
                )}
                <Button
                    variant="primary"
                    className="w-full"
                    loading={busy}
                    disabled={busy || action.disabled}
                    onClick={action.onClick}
                    data-testid="information-request-send"
                >
                    {action.label}
                </Button>
            </PageStack.Footer>
        </PageStack>
    )
}
