'use client'

import { Field } from '@/components/0_Bruddle/Field'
import { ANSWER_TEXT_MAX } from '@/services/information-requests.types'
import { useFormatter, useTranslations } from 'next-intl'

/**
 * The typed answer. It holds the provider's limit of 3,000 characters while the user types, so the text
 * goes as typed and nothing is cut later (mono projects/bridge-rfis.md 3.5, R13). The control uses the
 * input recipe (`.input`); the app has no multi-line input primitive yet.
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
            <textarea
                id={id}
                value={value}
                maxLength={ANSWER_TEXT_MAX}
                rows={6}
                placeholder={t('answerPlaceholder')}
                aria-label={t('answerPlaceholder')}
                onChange={(event) => onChange(event.target.value)}
                className="input h-auto min-h-36 resize-none py-3 select-text"
                data-testid="information-request-text"
            />
        </Field>
    )
}
