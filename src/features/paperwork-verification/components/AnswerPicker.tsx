'use client'

import { twMerge } from '@/utils/tw'

import { forwardRef, useEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef } from 'react'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { usePaperworkVerificationTrack, useKycControl } from '../analytics'
import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import BaseInput from '@/components/0_Bruddle/BaseInput'
import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from '@/components/Global/Drawer'
import { Icon, type IconName } from '@/components/Global/Icons/Icon'
import { getFlagUrl } from '@/constants/countryCurrencyMapping'
import type { PaperworkVerificationField } from '@/app/actions/types/kyc-paperwork-verification.types'
import { buildResidenceCountryOptions } from '@/utils/residence-options'
import { humanizeOccupation, useOccupationLabels } from '../occupations/labels'
import { normalizeSearch, searchOccupations } from '../occupations/search'
import { useOptionLabel } from '../useOptionLabel'
import { NO_JOB, STATUS_JOBS, type JobMode } from '../paperworkVerification.utils'
import { IntermediaryConfirm } from './IntermediaryConfirm'

const FIELD_ICONS: Record<string, IconName> = {
    cardPurpose: 'credit-card',
    bankPurpose: 'bank',
    occupation: 'user',
    employmentStatus: 'user',
    annualSalary: 'dollar',
    expectedMonthlyVolume: 'arrow-up-right',
    sourceOfFunds: 'wallet',
    bankMonthlyPayments: 'arrow-up-right',
    actingAsIntermediary: 'users',
    cityOfBirth: 'home',
}

// What the card or account is for: the drawer's rows and the chosen pill carry the option's own icon.
const OPTION_ICONS: Record<string, Record<string, IconName>> = {
    cardPurpose: {
        personal_spending: 'wallet',
        travel: 'globe',
        online_shopping: 'fees',
        bills: 'home',
        business_expenses: 'docs',
    },
    bankPurpose: {
        personal_or_living_expenses: 'home',
        receive_salary: 'currency',
        receive_payment_for_freelancing: 'user',
        payments_to_friends_or_family_abroad: 'users',
        purchase_goods_and_services: 'fees',
        ecommerce_retail_payments: 'globe',
        protect_wealth: 'shield',
        investment_purposes: 'arrow-up-right',
        operating_a_company: 'docs',
        charitable_donations: 'invite-heart',
    },
}
const optionIcon = (field: string, option: string): IconName | undefined => OPTION_ICONS[field]?.[option]

// "On behalf of others" gets Bridge to decline the account for good: it sits second and asks again before it counts.
const INTERMEDIARY = 'actingAsIntermediary'
const asksIntermediary = (field: string, option: string) => field === INTERMEDIARY && option === 'yes'

// Most picked first; one list serves the card and the bank account.
const POPULAR_JOBS = [
    'software_developer_applications',
    'accountant_and_auditor',
    'registered_nurse',
    'retail_salesperson',
    'customer_service_representative',
    'graphic_designer',
    'lawyer',
    'taxi_driver',
    'waiter_or_waitress',
    'web_developer',
    'cashier',
    'student',
]
const MAX_RESULTS = 40

const matchesQuery = (text: string, words: string[]) => words.every((word) => normalizeSearch(text).includes(word))

function Flag({ country, size }: { country: string; size: 'xs' | 's' }) {
    return (
        <Image
            src={getFlagUrl(country.toLowerCase())}
            alt=""
            width={64}
            height={64}
            className={size === 'xs' ? 'size-6 rounded-full object-cover' : 'size-8 rounded-full object-cover'}
        />
    )
}

function Leading({ field, value, size }: { field: PaperworkVerificationField; value: string; size: 'xs' | 's' }) {
    if (field.kind === 'country' && value) return <Flag country={value} size={size} />
    // gray = nothing chosen yet (design.md); an empty bubble read as a broken image
    if (!value) return <IconBubble icon="question-mark" size={size} color="gray" />
    return (
        <IconBubble icon={optionIcon(field.key, value) ?? FIELD_ICONS[field.key] ?? 'check'} size={size} color="blue" />
    )
}

/** The pill a sentence answer sits in ("I earn [pill] a year"); a drawer trigger passes its props through. */
export const SentencePill = forwardRef<
    HTMLButtonElement,
    {
        field: PaperworkVerificationField
        value: string
        shown: string
        title: string
        invalid?: boolean
    } & Omit<ComponentPropsWithoutRef<'button'>, 'value' | 'title'>
>(function SentencePill({ field, value, shown, title, invalid, ...props }, ref) {
    return (
        <Button
            ref={ref}
            {...props}
            variant="secondary"
            size="compact"
            shadowSize="2"
            aria-label={`${title}: ${shown}`}
            aria-haspopup="dialog"
            aria-invalid={invalid || undefined}
            data-testid={`verify-pick-${field.key}`}
            className={twMerge(
                'inline-flex w-fit max-w-[calc(100vw_-_8.5rem)] min-w-0 align-middle',
                // This standalone answer can use the full line. Truncation can hide who the user represents.
                field.key === 'actingAsIntermediary' && 'mx-0 h-auto min-h-9 max-w-full py-1',
                (field.kind === 'place' || field.kind === 'text') && 'ph-mask ph-sensitive',
                props.className
            )}
            icon={<Leading field={field} value={value} size="xs" />}
            iconContainerClassName="size-6"
        >
            <span
                className={twMerge(
                    'block min-w-0',
                    field.key === 'actingAsIntermediary' ? 'wrap-anywhere whitespace-normal' : 'truncate'
                )}
                title={shown}
            >
                {shown}
            </span>
            <Icon name="chevron-down" size={20} className="shrink-0" />
        </Button>
    )
})

/**
 * The inline answer pill of a sentence question ("I earn [pill] a year"): the
 * signup pair screen's picker, opening a drawer of the field's options, or a
 * searchable list for jobs and countries.
 */
export function AnswerPicker({
    field,
    value,
    onChange,
    invalid,
    variant = 'pill',
    id,
    jobMode,
}: {
    field: PaperworkVerificationField
    value: string
    onChange: (value: string) => void
    invalid?: boolean
    /** 'pill' sits inside a sentence; 'field' is a full-width labelled control in a form. */
    variant?: 'pill' | 'field'
    id?: string
    /** With the work status asked: the job list holds jobs only, plus this way of asking's "no job". */
    jobMode?: JobMode
}) {
    const t = useTranslations('kyc.paperworkVerification')
    const locale = useLocale()
    const label = useOptionLabel()
    const [open, setOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [confirming, setConfirming] = useState(false)
    const track = usePaperworkVerificationTrack()
    const control = useKycControl()
    const chose = useRef(false)
    const searched = useRef(false)
    const reportedEmpty = useRef(false)
    const isJob = field.kind === 'occupation'
    const noJob = isJob && jobMode ? NO_JOB[jobMode] : undefined
    const searchable = isJob || field.kind === 'country'
    const jobLabels = useOccupationLabels(isJob)
    const countries = useMemo(
        () => (field.kind === 'country' ? buildResidenceCountryOptions(locale) : []),
        [field.kind, locale]
    )
    const optionLabel = (option: string) => {
        if (isJob && option === noJob) return t(`jobNone.${jobMode}` as never)
        if (isJob) return jobLabels?.[option] ?? humanizeOccupation(option)
        if (field.kind === 'country') return countries.find((c) => c.value === option)?.label ?? option
        return field.optionLabels?.[option] ?? label(field.key, option)
    }
    const options =
        field.kind === 'country'
            ? countries.map((c) => c.value)
            : (field.options ?? [])
                  .filter((o) => !(isJob && jobMode && STATUS_JOBS.has(o) && o !== noJob))
                  .sort((a, b) => Number(asksIntermediary(field.key, a)) - Number(asksIntermediary(field.key, b)))
    const shown = value ? optionLabel(value) : t('choose')
    const title = t(
        (isJob && (jobMode === 'last' || jobMode === 'future')
            ? `pickerTitle.occupation_${jobMode}`
            : `pickerTitle.${field.key}`) as never
    )

    const words = normalizeSearch(query).split(/\s+/).filter(Boolean)
    const matches = !words.length
        ? options
        : isJob
          ? searchOccupations(options, optionLabel, query, locale)
          : options.filter((o) => matchesQuery(optionLabel(o), words) || o === query)
    const popularJobs =
        isJob && !words.length
            ? [...new Set([value, noJob, ...POPULAR_JOBS])].filter(
                  (job): job is string => !!job && options.includes(job)
              )
            : []
    const popular = popularJobs.length ? popularJobs : null
    const listed = popular ?? (searchable ? matches.slice(0, MAX_RESULTS) : options)

    const openChange = (next: boolean) => {
        if (next === open) return
        if (next) {
            control.track(field.key, 'open')
            chose.current = false
            searched.current = false
            reportedEmpty.current = false
            track(ANALYTICS_EVENTS.KYC_PV_PICKER_OPENED, { field: field.key, had_answer: !!value })
        } else {
            if (!chose.current) control.track(field.key, 'dismiss')
            track(ANALYTICS_EVENTS.KYC_PV_PICKER_CLOSED, {
                field: field.key,
                chose: chose.current,
                searched: searched.current,
            })
        }
        setOpen(next)
        setConfirming(false)
    }
    const commit = (option: string) => {
        control.track(field.key, 'select')
        chose.current = true
        onChange(option)
        openChange(false)
        setQuery('')
    }
    const choose = (option: string) => {
        if (!asksIntermediary(field.key, option) || value === option) return commit(option)
        control.track(`${INTERMEDIARY}_confirm`, 'open')
        setConfirming(true)
    }

    const noMatch = searchable && open && words.length > 0 && matches.length === 0
    useEffect(() => {
        if (!noMatch || reportedEmpty.current) return
        reportedEmpty.current = true
        track(ANALYTICS_EVENTS.KYC_PV_SEARCH_EMPTY, { field: field.key, query_length: query.trim().length })
        // Once per open drawer: the first query that finds nothing is the signal.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [noMatch])

    return (
        <Drawer open={open} onOpenChange={openChange} shouldScaleBackground={false}>
            <DrawerTrigger asChild>
                {variant === 'field' ? (
                    <button
                        type="button"
                        id={id}
                        aria-haspopup="dialog"
                        aria-invalid={invalid || undefined}
                        data-testid={`verify-pick-${field.key}`}
                        className="input flex h-12 w-full items-center gap-2 px-4 text-left"
                    >
                        {value && <Leading field={field} value={value} size="xs" />}
                        <span
                            className={
                                value ? 'min-w-0 flex-1 truncate' : 'min-w-0 flex-1 truncate text-foreground-secondary'
                            }
                        >
                            {shown}
                        </span>
                        <Icon name="chevron-down" size={20} className="shrink-0" />
                    </button>
                ) : (
                    <SentencePill field={field} value={value} shown={shown} title={title} invalid={invalid} />
                )}
            </DrawerTrigger>
            <DrawerContent className="ph-mask ph-sensitive">
                {confirming ? (
                    <IntermediaryConfirm onOnlyMyself={() => commit('no')} onConfirm={() => commit('yes')} />
                ) : (
                    // A search keeps one height while results filter, so the sheet does not jump.
                    <div className={searchable ? 'flex min-h-[75vh] flex-col gap-4 pb-4' : 'flex flex-col gap-4 pb-4'}>
                        <DrawerTitle>{title}</DrawerTitle>
                        {searchable && (
                            <div className="sticky top-0 z-10 bg-white">
                                <BaseInput
                                    type="search"
                                    autoComplete="off"
                                    value={query}
                                    onChange={(e) => {
                                        control.trackOnce(`${field.key}_search`, 'change')
                                        searched.current = true
                                        setQuery(e.target.value)
                                    }}
                                    placeholder={t(field.kind === 'country' ? 'search.country' : 'search.occupation')}
                                    aria-label={t(field.kind === 'country' ? 'search.country' : 'search.occupation')}
                                    leftContent={<Icon name="search" size={20} className="text-foreground-secondary" />}
                                />
                            </div>
                        )}
                        <div className="flex flex-col gap-2">
                            {popular && <p className="text-label-m text-foreground-secondary">{t('search.popular')}</p>}
                            {searchable && !popular && words.length > 0 && matches.length > 0 && (
                                <p className="text-label-m text-foreground-secondary">
                                    {t('search.matches', { count: matches.length })}
                                </p>
                            )}
                            {listed.length > 0 ? (
                                <ListGroup>
                                    {listed.map((option) => (
                                        <ListItem
                                            key={option}
                                            title={optionLabel(option)}
                                            leading={
                                                field.kind === 'country' ? (
                                                    <Flag country={option} size="s" />
                                                ) : optionIcon(field.key, option) ? (
                                                    <IconBubble
                                                        icon={optionIcon(field.key, option)!}
                                                        size="s"
                                                        color="blue"
                                                    />
                                                ) : undefined
                                            }
                                            trailing={option === value ? <Icon name="check" size={20} /> : undefined}
                                            aria-label={optionLabel(option)}
                                            className={option === value ? 'bg-background-selection' : undefined}
                                            onClick={() => choose(option)}
                                        />
                                    ))}
                                </ListGroup>
                            ) : (
                                <p className="text-body-s text-foreground-secondary">
                                    {t(field.kind === 'country' ? 'search.noCountry' : 'search.noJob', { query })}
                                </p>
                            )}
                            {popular && (
                                <p className="text-body-s text-foreground-secondary">
                                    {t('search.typeToSearch', { count: options.length })}
                                </p>
                            )}
                            {searchable && !popular && matches.length > MAX_RESULTS && (
                                <p className="text-body-s text-foreground-secondary">{t('search.keepTyping')}</p>
                            )}
                        </div>
                    </div>
                )}
            </DrawerContent>
        </Drawer>
    )
}
