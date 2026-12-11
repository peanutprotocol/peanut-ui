'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { FieldError } from '@/components/0_Bruddle/FieldError'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import type { PaperworkVerificationField } from '@/app/actions/types/kyc-paperwork-verification.types'
import { humanizeOccupation, useOccupationLabels } from '@/features/paperwork-verification/occupations/labels'
import { jobModeOf, maskedUntouched, NO_JOB } from '@/features/paperwork-verification/paperworkVerification.utils'
import { useOptionLabel } from '@/features/paperwork-verification/useOptionLabel'
import type { InformationRequestItem } from '@/services/information-requests.types'
import { formatMaskedCpf } from '@/utils/br-tax-id.utils'
import { localizedCountryName } from '@/utils/country-name.utils'
import { useLocale, useTranslations } from 'next-intl'
import { filesOverRequestLimit, itemAnswered, visibleItemFields, type SendStatus } from '../requestFlow'

const EMPTY_FIELDS: Record<string, string> = {}

/**
 * The last step: every answer at a glance, each row back to its step, and the one send. The answers go
 * to our provider as the user wrote them (R13). After an unknown outcome the screen checks before it
 * offers another send. A line that said "as you wrote them" was cut for the word budget (Aleks, 2 Dec).
 */
export function RequestSendScreen({
    items,
    texts,
    files,
    fields = {},
    status,
    busy,
    onEdit,
    onBack,
    onSend,
    onCheckAgain,
}: {
    items: readonly InformationRequestItem[]
    texts: Readonly<Record<string, string>>
    files: Readonly<Record<string, readonly File[]>>
    fields?: Readonly<Record<string, Readonly<Record<string, string>>>>
    status: SendStatus
    busy: boolean
    onEdit: (index: number) => void
    onBack: () => void
    onSend: () => void
    onCheckAgain: () => void
}) {
    const t = useTranslations('informationRequest')
    const tPaperwork = useTranslations('kyc.paperworkVerification')
    const tRoot = useTranslations()
    const locale = useLocale()
    const optionLabel = useOptionLabel()
    const hasOccupation = items.some((item) => item.fields?.some((field) => field.kind === 'occupation'))
    const occupationLabels = useOccupationLabels(hasOccupation)
    const itemFiles = (item: InformationRequestItem) => files[item.id] ?? []
    const itemFields = (item: InformationRequestItem) => fields[item.id] ?? EMPTY_FIELDS

    const formatField = (
        field: PaperworkVerificationField,
        values: Readonly<Record<string, string>>,
        itemFieldsList: readonly PaperworkVerificationField[]
    ): string | undefined => {
        const value = (field.locked ? (field.value ?? '') : (values[field.key] ?? '')).trim()
        if (!value) return undefined
        if (field.kind === 'country') return localizedCountryName(locale, value, value)
        if (field.kind === 'occupation') {
            const jobMode = jobModeOf([...itemFieldsList], values.employmentStatus)
            if (NO_JOB[jobMode] === value) return tPaperwork(`jobNone.${jobMode}` as never)
            return occupationLabels?.[value] ?? humanizeOccupation(value)
        }
        if (field.kind === 'choice' || field.kind === 'select')
            return field.optionLabels?.[value] ?? optionLabel(field.key, value)
        if (field.kind === 'toggle') return tRoot(value === 'yes' ? 'profile.details.yes' : 'profile.details.no')
        if (field.kind === 'taxId' && field.format === 'cpf' && maskedUntouched(field, { ...values }))
            return formatMaskedCpf(value)
        return value
    }

    // the answer as typed, then structured fields, then the files by name; an item the questions gained since reads "No answer yet"
    const summary = (item: InformationRequestItem) => {
        const values = itemFields(item)
        if (!itemAnswered(item, texts[item.id], itemFiles(item), values)) return t('noAnswer')
        const fieldsList = item.answerKinds.includes('fields') ? visibleItemFields(item.fields ?? [], values) : []
        return [
            item.answerKinds.includes('text') ? texts[item.id]?.trim() : undefined,
            ...fieldsList.map((field) => formatField(field, values, item.fields ?? [])),
            ...(item.answerKinds.includes('document') ? itemFiles(item).map((file) => file.name) : []),
        ]
            .filter(Boolean)
            .join(', ')
    }
    const complete = items.every((item) => itemAnswered(item, texts[item.id], itemFiles(item), itemFields(item)))
    const tooLarge = filesOverRequestLimit(files)
    const unknown = status.kind === 'checking' || status.kind === 'check_failed'

    const action =
        status.kind === 'check_failed'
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
                                // the line repeats the typed answer and the file names: masked in the replay (our
                                // heading stays readable), and the row's tap is sent without its text
                                className="ph-sensitive"
                                title={t(`templates.${item.template}`)}
                                body={<span className="ph-mask block truncate">{summary(item)}</span>}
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
