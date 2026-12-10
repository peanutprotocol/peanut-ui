'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { CarouselDots } from '@/components/0_Bruddle/CarouselDots'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import { QuestionFields } from '@/features/paperwork-verification/components/QuestionFields'
import type { InformationRequestItem } from '@/services/information-requests.types'
import { useTranslations } from 'next-intl'
import { filesLeft, itemAnswered, type FileProblem } from '../requestFlow'
import { AnswerTextField } from './AnswerTextField'
import { DocumentPicker } from './DocumentPicker'

const EMPTY_RECORD: Record<string, string> = {}
const NOOP_FIELD = () => {}

/**
 * One requested item: our heading for its subject, the approved question, and the answers it asks for
 * (text, a document or photo, structured fields, or a combination: each listed kind is required). One title
 * across the flow; the step changes, the title does not.
 */
export function RequestItemScreen({
    item,
    index,
    count,
    text,
    files,
    fileError,
    residence = null,
    fieldValues = EMPTY_RECORD,
    fieldErrors = EMPTY_RECORD,
    onText,
    onField = NOOP_FIELD,
    onAddFiles,
    onRemoveFile,
    onBack,
    onContinue,
}: {
    item: InformationRequestItem
    index: number
    count: number
    text: string
    files: readonly File[]
    fileError: FileProblem | null
    residence?: string | null
    fieldValues?: Record<string, string>
    fieldErrors?: Record<string, string>
    onText: (text: string) => void
    onField?: (key: string, value: string) => void
    onAddFiles: (files: File[]) => void
    onRemoveFile: (index: number) => void
    onBack: () => void
    onContinue: () => void
}) {
    const t = useTranslations('informationRequest')
    const tRoot = useTranslations()
    return (
        <PageStack>
            <NavHeader title={t('title')} onPrev={onBack} />
            <div className="flex flex-col gap-6" data-testid={`information-request-item-${index + 1}`}>
                {count > 1 && (
                    <CarouselDots
                        count={count}
                        activeIndex={index}
                        aria-label={tRoot('kyc.paperworkVerification.progress', { current: index + 1, total: count })}
                        className="justify-center"
                    />
                )}
                <TitleBlock title={t(`templates.${item.template}`)} size="s">
                    {/* ph-mask: an approved question can name the user, an address or a sender; the replay and
                        the session-review transcript built from it show it masked */}
                    <p className="ph-mask text-body-m whitespace-pre-line text-foreground-primary">{item.question}</p>
                </TitleBlock>
                {item.answerKinds.includes('fields') && item.fields && item.fields.length > 0 && (
                    <div className="ph-sensitive">
                        <QuestionFields
                            fields={item.fields}
                            values={fieldValues}
                            errors={fieldErrors}
                            residence={residence}
                            onChange={onField}
                            sentencesAsHeading={false}
                            sentenceSize="s"
                        />
                    </div>
                )}
                {item.answerKinds.includes('text') && (
                    <AnswerTextField id={`information-request-${item.id}`} value={text} onChange={onText} />
                )}
                {item.answerKinds.includes('document') && (
                    <DocumentPicker
                        files={files}
                        canAdd={filesLeft(files, item.maxFiles) > 0}
                        error={fileError}
                        onAdd={onAddFiles}
                        onRemove={onRemoveFile}
                    />
                )}
            </div>
            <PageStack.Footer>
                <Button
                    variant="primary"
                    className="w-full"
                    disabled={!itemAnswered(item, text, files, fieldValues)}
                    onClick={onContinue}
                    data-testid="information-request-continue"
                >
                    {tRoot('common.continue')}
                </Button>
            </PageStack.Footer>
        </PageStack>
    )
}
