'use client'

import { Field } from '@/components/0_Bruddle/Field'
import { Textarea } from '@/components/0_Bruddle/Textarea'
import { ANSWER_TEXT_MAX } from '@/services/information-requests.types'
import { useFormatter, useTranslations } from 'next-intl'

/**
 * The typed answer. It holds the provider's limit of 3,000 characters while the user types, so the text
 * goes as typed and nothing is cut later (mono projects/bridge-rfis.md 3.5, R13).
 */
export function AnswerTextField({
    id,
    value,
    onChange,
}: {
    id: string
    value: string
    onChange: (value: string) => void
}) {
    const t = useTranslations('informationRequest')
    const format = useFormatter()
    return (
        <Field
            htmlFor={id}
            helper={t('characters', { count: format.number(value.length), max: format.number(ANSWER_TEXT_MAX) })}
        >
            <Textarea
                id={id}
                value={value}
                maxLength={ANSWER_TEXT_MAX}
                placeholder={t('answerPlaceholder')}
                aria-label={t('answerPlaceholder')}
                onChange={(event) => onChange(event.target.value)}
                data-testid="information-request-text"
            />
        </Field>
    )
}
