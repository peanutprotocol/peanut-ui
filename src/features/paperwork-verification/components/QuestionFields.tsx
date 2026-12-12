'use client'

import { Fragment, type ReactNode, useId, useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import BaseInput from '@/components/0_Bruddle/BaseInput'
import { Field } from '@/components/0_Bruddle/Field'
import { Callout } from '@/components/0_Bruddle/Callout'
import { FieldError } from '@/components/0_Bruddle/FieldError'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { MINI_HEADER_CLASS } from '@/components/0_Bruddle/MiniHeader'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Toggle } from '@/components/0_Bruddle/Toggle'
import { twMerge } from '@/utils/tw'
import { getFlagUrl } from '@/constants/countryCurrencyMapping'
import type {
    PaperworkVerificationAnswers,
    PaperworkVerificationField,
} from '@/app/actions/types/kyc-paperwork-verification.types'
import { localizedCountryName } from '@/utils/country-name.utils'
import { countryForPhone } from '../callingCodes'
import { useKycControl } from '../analytics'
import { useOptionLabel } from '../useOptionLabel'
import { fieldErrorKey, formatTaxId, jobModeOf, looksLikeItin, maskedUntouched } from '../paperworkVerification.utils'
import { AnswerPicker } from './AnswerPicker'
import { PlacePicker } from './PlaceField'
import { PostalCodeField } from './PostalCodeField'
import { formatMaskedCpf } from '@/utils/br-tax-id.utils'

const SENTENCE_KINDS = new Set(['choice', 'occupation', 'country', 'place'])
// A conditional field belongs with the form control it depends on, not in the heading sentences.
export const isSentenceField = (field: PaperworkVerificationField) =>
    field.key !== 'state' && field.key !== 'foreignTaxCountry' && SENTENCE_KINDS.has(field.kind) && !field.locked

function formatDateOfBirth(value: string): string {
    const digits = value.replace(/\D/g, '').slice(0, 8)
    if (digits.length <= 4) return digits
    if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`
}

const ADDRESS_AUTOCOMPLETE: Record<string, string> = {
    street: 'address-line1',
    buildingNumber: 'address-line2',
    town: 'address-level2',
    state: 'address-level1',
}

const nowrap = (chunks: ReactNode) => <span className="inline-block max-w-full whitespace-nowrap">{chunks}</span>

function Flag({ country }: { country: string }) {
    return (
        <Image
            src={getFlagUrl(country.toLowerCase())}
            alt=""
            width={40}
            height={40}
            className="size-5 rounded-full object-cover"
        />
    )
}

/**
 * The fields of one or more question steps. Tap questions read as sentences
 * with an answer pill ("I was born in [pill]"); typed ones (address, phone,
 * tax number) are labelled fields. Values live in the caller's memory only.
 */
export function QuestionFields({
    fields,
    formFields = fields,
    values,
    errors,
    residence,
    onChange,
    sentenceSize = 'm',
    sentencesAsHeading = true,
    phonePartner = 'card',
    taxIdInTitle = false,
    sections,
    onFieldBlur,
    onChangeResidence,
}: {
    fields: PaperworkVerificationField[]
    /** Dependencies such as employment status can be on a different page. */
    formFields?: PaperworkVerificationField[]
    /** The steps the fields come from: sentences of two or more steps are set apart under each step's label. */
    sections?: Array<{ id: string; keys: string[] }>
    values: PaperworkVerificationAnswers
    errors: Record<string, string>
    residence: string | null
    onChange: (key: string, value: string) => void
    onFieldBlur?: (key: string) => void
    onChangeResidence?: () => void
    /** One step leads with its sentences as the heading; a screen of several steps has its own title. */
    sentenceSize?: 'm' | 's'
    sentencesAsHeading?: boolean
    phonePartner?: 'card' | 'local'
    /** The screen title names the tax number ("What's your CPF?"): its label stays only as the input's accessible name. */
    taxIdInTitle?: boolean
}) {
    const t = useTranslations('kyc.paperworkVerification')
    const locale = useLocale()
    const Sentences = sentencesAsHeading ? 'h1' : 'p'
    const id = useId()
    // The work status words the job question, or answers it when Bridge does not need a job of that status.
    const asksStatus = formFields.some((f) => f.key === 'employmentStatus')
    const jobMode = jobModeOf(formFields, values.employmentStatus)
    const isVisibleSentence = (field: PaperworkVerificationField) =>
        isSentenceField(field) && !(jobMode === 'none' && field.key === 'occupation')
    const sentences = fields.filter(isVisibleSentence)
    const sentenceKey = (key: string) =>
        key === 'occupation' && (jobMode === 'last' || jobMode === 'future')
            ? `sentence.occupation_${jobMode}`
            : `sentence.${key}`
    const sentenceSections = (sections ?? [])
        .map((section) => ({ id: section.id, fields: sentences.filter((f) => section.keys.includes(f.key)) }))
        .filter((section) => section.fields.length > 0)
    const sectioned =
        (sections ?? []).filter((section) =>
            formFields.some((field) => section.keys.includes(field.key) && isVisibleSentence(field))
        ).length > 1
    const sentenceGroups = sectioned ? sentenceSections : [{ id: null, fields: sentences }]
    const typed = fields.filter((f) => !isSentenceField(f))
    const errorText = (key: string) => (errors[key] ? t(`errors.${fieldErrorKey(errors[key])}` as never) : null)
    const pill = (field: PaperworkVerificationField) =>
        field.kind === 'place' ? (
            <PlacePicker
                field={field}
                value={values[field.key] ?? ''}
                country={(field.countryField && values[field.countryField]) || null}
                invalid={!!errors[field.key]}
                onChange={(value) => onChange(field.key, value)}
            />
        ) : (
            <AnswerPicker
                field={field}
                value={values[field.key] ?? ''}
                invalid={!!errors[field.key]}
                onChange={(value) => onChange(field.key, value)}
                jobMode={field.key === 'occupation' && asksStatus ? jobMode : undefined}
            />
        )

    return (
        <>
            {sentences.length > 0 && (
                <div className="flex flex-col gap-2">
                    <Sentences
                        className={
                            sentenceSize === 'm'
                                ? 'text-heading-m leading-[2.875rem] compact:text-heading-s compact:leading-[2.625rem] tight:leading-[2.375rem]'
                                : 'text-heading-s leading-[2.625rem] compact:leading-[2.375rem]'
                        }
                    >
                        {sentenceGroups.map((group, groupIndex) => (
                            <Fragment key={group.id ?? 'sentences'}>
                                {group.id && (
                                    <span
                                        className={twMerge(
                                            MINI_HEADER_CLASS,
                                            'block leading-5',
                                            groupIndex > 0 ? 'mt-8 compact:mt-6' : undefined
                                        )}
                                    >
                                        {t(`sections.${group.id}` as never)}
                                    </span>
                                )}
                                {group.fields.map((field, index) => (
                                    <Fragment key={field.key}>
                                        {index > 0 && (
                                            <span
                                                aria-hidden="true"
                                                className={
                                                    sectioned || sentenceSize === 's'
                                                        ? 'block h-2'
                                                        : 'block h-5 compact:h-3'
                                                }
                                            />
                                        )}
                                        {t.has(sentenceKey(field.key) as never)
                                            ? t.rich(sentenceKey(field.key) as 'sentence.cardPurpose', {
                                                  nw: nowrap,
                                                  pill: () => pill(field),
                                              })
                                            : pill(field)}
                                    </Fragment>
                                ))}
                            </Fragment>
                        ))}
                    </Sentences>
                    {sentences.map((field) => (
                        <FieldError key={field.key} data-testid={`verify-error-${field.key}`}>
                            {errorText(field.key)}
                        </FieldError>
                    ))}
                </div>
            )}
            {typed.length > 0 && (
                <TypedFields
                    fields={typed}
                    values={values}
                    residence={residence}
                    locale={locale}
                    idPrefix={id}
                    errorText={errorText}
                    onChange={onChange}
                    onFieldBlur={onFieldBlur}
                    onChangeResidence={onChangeResidence}
                    phonePartner={phonePartner}
                    taxIdInTitle={taxIdInTitle}
                />
            )}
        </>
    )
}

function TypedFields({
    fields,
    values,
    residence,
    locale,
    idPrefix,
    errorText,
    onChange,
    onFieldBlur,
    onChangeResidence,
    phonePartner,
    taxIdInTitle,
}: {
    fields: PaperworkVerificationField[]
    values: PaperworkVerificationAnswers
    residence: string | null
    locale: string
    idPrefix: string
    errorText: (key: string) => string | null
    onChange: (key: string, value: string) => void
    onFieldBlur?: (key: string) => void
    onChangeResidence?: () => void
    phonePartner: 'card' | 'local'
    taxIdInTitle: boolean
}) {
    const t = useTranslations('kyc.paperworkVerification')
    const optionLabel = useOptionLabel()
    const control = useKycControl()
    const typedChange = (key: string, value: string) => {
        control.trackOnce(key, 'change')
        onChange(key, value)
    }
    const byKey = useMemo(() => new Map(fields.map((f) => [f.key, f])), [fields])
    const select = (field: PaperworkVerificationField) => {
        const inputId = `${idPrefix}-${field.key}`
        const error = errorText(field.key)
        return (
            <select
                id={inputId}
                name={field.key}
                className="input h-12 w-full px-4"
                value={values[field.key] ?? ''}
                onChange={(event) => {
                    control.track(field.key, 'select')
                    onChange(field.key, event.target.value)
                }}
                onBlur={() => onFieldBlur?.(field.key)}
                required={field.required}
                disabled={field.locked}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${inputId}-error` : undefined}
                data-testid={`verify-input-${field.key}`}
            >
                <option value="">{t('choose')}</option>
                {(field.options ?? []).map((option) => (
                    <option key={option} value={option}>
                        {field.optionLabels?.[option] ?? optionLabel(field.key, option)}
                    </option>
                ))}
            </select>
        )
    }
    const labelInTitle = (field: PaperworkVerificationField) => taxIdInTitle && field.kind === 'taxId'
    const input = (field: PaperworkVerificationField, extra?: Partial<React.ComponentProps<typeof BaseInput>>) => {
        const inputId = `${idPrefix}-${field.key}`
        const error = errorText(field.key)
        return (
            <BaseInput
                id={inputId}
                name={field.key}
                aria-label={labelInTitle(field) ? labelFor(field) : undefined}
                value={values[field.key] ?? ''}
                onChange={(e) => typedChange(field.key, e.target.value)}
                onBlur={() => onFieldBlur?.(field.key)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${inputId}-error` : undefined}
                aria-required={field.required || undefined}
                enterKeyHint="next"
                maxLength={100}
                placeholder={field.required ? undefined : t('optional')}
                // at large text sizes "Optional" ends in … in a narrow field rather than a hard cut
                className={field.required ? undefined : 'text-ellipsis'}
                data-testid={`verify-input-${field.key}`}
                {...extra}
            />
        )
    }
    const labelFor = (field: PaperworkVerificationField) =>
        field.key === 'taxId' && field.kind === 'taxId'
            ? t(`tax.label.${field.format ?? 'other'}` as never)
            : t.has(`labels.${field.key}` as never)
              ? t(`labels.${field.key}` as never)
              : field.kind === 'taxId'
                ? t(`tax.label.${field.format ?? 'other'}` as never)
                : field.key

    const fieldFor = (
        field: PaperworkVerificationField | undefined,
        children: (f: PaperworkVerificationField) => ReactNode,
        helper?: ReactNode
    ) => {
        if (!field) return null
        const inputId = `${idPrefix}-${field.key}`
        return (
            <Field
                key={field.key}
                label={labelInTitle(field) ? undefined : labelFor(field)}
                htmlFor={inputId}
                error={errorText(field.key)}
                errorId={`${inputId}-error`}
                helper={helper}
            >
                {children(field)}
            </Field>
        )
    }

    const address = ['street', 'buildingNumber', 'town', 'state', 'postCode', 'country'].some((k) => byKey.has(k))
    const known = new Set(['street', 'buildingNumber', 'town', 'state', 'postCode', 'country', 'phone', 'taxId'])
    const postCode = byKey.get('postCode')
    const country = byKey.get('country')
    const phone = byKey.get('phone')
    const tax = byKey.get('taxId')
    const taxFormat = tax?.format ?? null
    const taxValue = tax ? (values[tax.key] ?? '') : ''
    const itin = looksLikeItin(taxFormat, taxValue)
    const hideForeignTax = byKey.has('hasForeignTaxRegistration') && values.hasForeignTaxRegistration !== 'yes'
    const extraFields = fields.filter(
        (f) => !known.has(f.key) && !(hideForeignTax && (f.key === 'foreignTaxCountry' || f.key === 'foreignTaxId'))
    )

    return (
        <div className="flex flex-col gap-4 compact:gap-3">
            {address && (
                <>
                    <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
                        {fieldFor(
                            byKey.get('street'),
                            (f) => input(f, { autoComplete: ADDRESS_AUTOCOMPLETE.street }),
                            byKey.get('street')?.minAddressLineLength
                                ? t('addressMinimum', { count: byKey.get('street')!.minAddressLineLength! })
                                : undefined
                        )}
                        {fieldFor(byKey.get('buildingNumber'), (f) =>
                            input(f, { autoComplete: ADDRESS_AUTOCOMPLETE.buildingNumber })
                        )}
                    </div>
                    {fieldFor(byKey.get('town'), (f) => input(f, { autoComplete: ADDRESS_AUTOCOMPLETE.town }))}
                    <div className="grid grid-cols-2 gap-3">
                        {fieldFor(byKey.get('state'), (f) =>
                            f.kind === 'select' || f.kind === 'choice'
                                ? select(f)
                                : input(f, { autoComplete: ADDRESS_AUTOCOMPLETE.state })
                        )}
                        {postCode && (
                            <PostalCodeField
                                id={`${idPrefix}-postCode`}
                                label={labelFor(postCode)}
                                value={values.postCode ?? ''}
                                required={postCode.required}
                                error={errorText('postCode')}
                                onChange={(value) => typedChange('postCode', value)}
                                onBlur={() => onFieldBlur?.('postCode')}
                            />
                        )}
                    </div>
                    {country &&
                        fieldFor(
                            country,
                            (f) => {
                                const code = f.value ?? values[f.key] ?? residence ?? ''
                                // shown, never edited here: plain text under its label, so a long country name wraps at large text sizes
                                return (
                                    <div
                                        id={`${idPrefix}-${f.key}`}
                                        data-testid="verify-input-country"
                                        className={twMerge(
                                            'input relative flex h-auto min-h-12 items-center py-3 break-words',
                                            !!code && 'pl-10',
                                            f.locked &&
                                                'border-border-subtle bg-background-disabled text-foreground-secondary'
                                        )}
                                    >
                                        {code && (
                                            <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2">
                                                <Flag country={code} />
                                            </span>
                                        )}
                                        <span className="min-w-0">
                                            {code ? localizedCountryName(locale, code, code) : ''}
                                        </span>
                                    </div>
                                )
                            },
                            country.locked && onChangeResidence ? (
                                <LinkButton
                                    onClick={() => {
                                        control.track('change_residence', 'tap')
                                        onChangeResidence()
                                    }}
                                    data-testid="verify-change-residence"
                                >
                                    {t('labels.changeResidence')}
                                </LinkButton>
                            ) : country.locked ? (
                                t('labels.countryLocked')
                            ) : undefined
                        )}
                </>
            )}
            {phone &&
                fieldFor(
                    phone,
                    (f) => {
                        const flag = countryForPhone(values[f.key] ?? '', residence)
                        return input(f, {
                            type: 'tel',
                            inputMode: 'tel',
                            autoComplete: 'tel',
                            leftContent: flag ? <Flag country={flag} /> : undefined,
                            enterKeyHint: 'done',
                        })
                    },
                    // Alone on its screen, the heading says what the number is for.
                    address ? t(`phoneNote.${phonePartner}`) : t('phoneHelp')
                )}
            {phone && !address && (
                <ListItem
                    leading={<IconBubble icon="lock" size="s" color="blue" />}
                    title={t('noSpam.title')}
                    body={t('noSpam.body')}
                    bodyWrap
                    data-testid="verify-phone-no-spam"
                />
            )}
            {tax &&
                maskedUntouched(tax, values) &&
                fieldFor(
                    tax,
                    // the saved value stays the API's mask: only how a CPF reads changes
                    (f) =>
                        input(f, {
                            readOnly: true,
                            value: taxFormat === 'cpf' ? formatMaskedCpf(f.value ?? '') : (f.value ?? ''),
                        }),
                    <LinkButton
                        onClick={() => {
                            control.track(`${tax.key}_clear`, 'tap')
                            onChange(tax.key, '')
                        }}
                        data-testid="verify-tax-replace"
                    >
                        {t('tax.replace')}
                    </LinkButton>
                )}
            {tax &&
                !maskedUntouched(tax, values) &&
                fieldFor(
                    tax,
                    (f) =>
                        input(f, {
                            inputMode: taxFormat && ['ssn', 'cuit', 'cpf'].includes(taxFormat) ? 'numeric' : 'text',
                            autoComplete: 'off',
                            autoCorrect: 'off',
                            spellCheck: false,
                            placeholder: t(`tax.placeholder.${taxFormat ?? 'other'}` as never),
                            // the format example ends in … rather than a hard cut at large text sizes
                            className: 'text-ellipsis',
                            enterKeyHint: 'done',
                            maxLength: 30,
                            onChange: (e) => typedChange(f.key, formatTaxId(taxFormat, e.target.value)),
                            'aria-invalid': itin || errorText(f.key) ? true : undefined,
                        }),
                    itin ? undefined : t(`tax.help.${taxFormat ?? 'other'}` as never)
                )}
            {itin && !errorText('taxId') && <FieldError>{t('errors.itinNotAccepted')}</FieldError>}
            {groupToggles(extraFields).map((group) =>
                Array.isArray(group) ? (
                    <div key={group[0].key} className="flex flex-col gap-2">
                        <ListGroup>
                            {group.map((f) => {
                                const title = t(`labels.${f.key}` as never)
                                return (
                                    <ListItem
                                        key={f.key}
                                        title={title}
                                        body={
                                            t.has(`toggleNotes.${f.key}` as never)
                                                ? t(`toggleNotes.${f.key}` as never)
                                                : undefined
                                        }
                                        bodyWrap
                                        className="py-3"
                                        trailing={
                                            <Toggle
                                                checked={values[f.key] === 'yes'}
                                                onChange={(on) => {
                                                    control.track(f.key, 'toggle')
                                                    onChange(f.key, on ? 'yes' : 'no')
                                                }}
                                                aria-label={title}
                                                data-testid={`verify-toggle-${f.key}`}
                                            />
                                        }
                                    />
                                )
                            })}
                        </ListGroup>
                        {group.map((f) =>
                            errorText(f.key) ? (
                                <FieldError key={f.key} data-testid={`verify-error-${f.key}`}>
                                    {errorText(f.key)}
                                </FieldError>
                            ) : values[f.key] === 'yes' && t.has(`whenYes.${f.key}` as never) ? (
                                // A yes that rules something out says so before Continue, not after.
                                <Callout key={f.key} priority="info" data-testid={`verify-note-${f.key}`}>
                                    {t(`whenYes.${f.key}` as never)}
                                </Callout>
                            ) : null
                        )}
                    </div>
                ) : group.kind === 'select' ? (
                    fieldFor(group, select)
                ) : group.kind === 'country' ? (
                    fieldFor(group, (f) => (
                        <AnswerPicker
                            variant="field"
                            id={`${idPrefix}-${f.key}`}
                            field={f}
                            value={values[f.key] ?? ''}
                            invalid={!!errorText(f.key)}
                            onChange={(value) => onChange(f.key, value)}
                        />
                    ))
                ) : (
                    fieldFor(group, (field) =>
                        field.key === 'dateOfBirth'
                            ? input(field, {
                                  inputMode: 'numeric',
                                  autoComplete: 'bday',
                                  placeholder: 'YYYY-MM-DD',
                                  maxLength: 10,
                                  onChange: (e) => typedChange(field.key, formatDateOfBirth(e.target.value)),
                              })
                            : input(field)
                    )
                )
            )}
        </div>
    )
}

/** Consecutive toggles share one list; every other field stands alone. */
function groupToggles(
    fields: PaperworkVerificationField[]
): Array<PaperworkVerificationField | PaperworkVerificationField[]> {
    const out: Array<PaperworkVerificationField | PaperworkVerificationField[]> = []
    for (const field of fields) {
        const last = out[out.length - 1]
        if (field.kind === 'toggle' && Array.isArray(last)) last.push(field)
        else out.push(field.kind === 'toggle' ? [field] : field)
    }
    return out
}
