'use client'

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { Icon } from '@/components/Global/Icons/Icon'
import SetupTitleBlock from '@/components/Setup/components/SetupTitleBlock'
import { clearLocalVerifyFieldError, noteLocalVerifyFieldError } from '@/features/stuck-detector/signalStore'
import type {
    PaperworkQuestionsFeature,
    PaperworkVerificationStep,
    PaperworkVerificationStepId,
} from '@/app/actions/types/kyc-paperwork-verification.types'
import { ANALYTICS_EVENTS, type AnalyticsEvent } from '@/constants/analytics.consts'
import {
    KycControlScreenProvider,
    secondsSince,
    stepsLabel,
    trackKycControl,
    trackPaperworkVerification,
    useKycControl,
    usePaperworkVerificationTrack,
    usePaperworkVerificationTrackingContext,
    PaperworkVerificationTrackingProvider,
} from '../analytics'
import { isE164 } from '../callingCodes'
import { useAnswerForm, type AnswerFormError, type SaveOutcome } from '../useAnswerForm'
import {
    addressLineTooShort,
    leavingKeepsAnswers,
    looksLikeItin,
    questionPages,
    stepComplete,
    whyKeyOf,
} from '../paperworkVerification.utils'
import { isZeroTaxId, taxIdOutcome, taxIdVerdict, useTaxIdChecker } from '../taxIdChecks'
import type { ExitForNow } from '../exitForNow.types'
import { isSentenceField, QuestionFields } from './QuestionFields'
import { ExitButton } from './ExitButton'
import { VerifyFooter, VerifyQuestionLayout } from './VerifyLayout'
import { WhyWeAskSheet } from './WhyWeAskSheet'
import { useStepTapGuard } from '@/hooks/useStepTapGuard'

const FORM_ERROR_KEYS: Record<AnswerFormError, string> = {
    retry: 'errors.retry',
    invalid_body: 'errors.invalidBody',
    unknown_step: 'errors.unknownStep',
    rate_limited: 'errors.rateLimited',
    feature_not_selected: 'errors.featureNotSelected',
    identity_submitted: 'errors.identitySubmitted',
    verification_complete: 'errors.identitySubmitted',
    document_not_allowed: 'errors.unavailable',
    unavailable: 'errors.unavailable',
    existing_verification: 'errors.unavailable',
    conflict: 'errors.unavailable',
    session_changed: 'errors.unavailable',
    retry_later: 'cpfRecord.retryLater',
}

/** Who keeps the phone number: the card partner when the card asks for it, else the local bank partner. */
export const phonePartner = (steps: PaperworkVerificationStep[]): 'card' | 'local' =>
    steps.find((s) => s.id === 'phone')?.features.includes('card') ? 'card' : 'local'

function useStepHeading(
    step: PaperworkVerificationStep
): { title: string; description?: string; namesTaxId?: boolean } | null {
    const t = useTranslations('kyc.paperworkVerification')
    if (step.fields.some(isSentenceField)) return null
    if (step.id === 'phone')
        return { title: t('titles.phone'), description: t(`descriptions.phone.${phonePartner([step])}`) }
    if (step.id === 'tax') {
        const format = step.fields.find((f) => f.kind === 'taxId')?.format
        const kind = format === 'ssn' || format === 'cpf' ? format : 'other'
        return {
            title: t(`tax.title.${kind}`),
            // "What's your CPF?" says it all: no line under it and no label repeating it (Aleks, smoke test 30 Nov)
            description: kind === 'cpf' ? undefined : t(`tax.description.${kind}`),
            namesTaxId: kind === 'cpf',
        }
    }
    // after a name mismatch the step asks the name too; an irregular CPF asks only the CPF
    if (step.id === 'cpfRecord') {
        const kind = step.fields.some((f) => f.key === 'fullName') ? 'name' : 'status'
        return { title: t(`cpfRecord.title.${kind}`), description: t(`cpfRecord.description.${kind}`) }
    }
    if (step.id === 'address' || step.id === 'declarations')
        return { title: t(`titles.${step.id}`), description: t(`descriptions.${step.id}`) }
    return null
}

type Track = (event: AnalyticsEvent, properties?: Record<string, unknown>) => void

/** A save's outcome in analytics, whether the screen waited for it or the flow saved it behind the next one. */
export function trackSaveOutcome(
    track: Track,
    outcome: SaveOutcome,
    { seconds, rejectedBefore }: { seconds: number; rejectedBefore: number }
) {
    if (outcome.ok) {
        track(ANALYTICS_EVENTS.KYC_PV_STEP_SAVED, { seconds_on_step: seconds, rejected_before: rejectedBefore })
        return
    }
    if (outcome.rejected) {
        const attempt = rejectedBefore + 1
        // This refusal repeats a tax declaration answer. Keep only the same
        // generic validation code the API permits in analytics.
        const errors = Object.entries(outcome.rejected.errors).map(([key, code]) => [
            key,
            code === 'us_citizen_not_supported' ? 'not_supported' : code,
        ])
        track(ANALYTICS_EVENTS.KYC_PV_STEP_REJECTED, {
            failed_step: outcome.rejected.step,
            fields: errors.map(([key]) => key),
            codes: errors.map(([, code]) => code),
            attempt,
        })
        for (const [key, code] of errors)
            track(ANALYTICS_EVENTS.KYC_PV_FIELD_ERROR, {
                field: key,
                code,
                source: 'server',
                failed_step: outcome.rejected.step,
                attempt,
            })
    }
    if (outcome.formError) track(ANALYTICS_EVENTS.KYC_PV_FORM_ERROR, { error: outcome.formError })
}

/** "Why do we ask?": what each answer is for, and that it only reaches the partner that needs it. */
export function WhyWeAsk({ steps }: { steps: Array<PaperworkVerificationStepId | 'nationality'> }) {
    const t = useTranslations('kyc.paperworkVerification')
    const track = usePaperworkVerificationTrack()
    const control = useKycControl()
    return (
        <WhyWeAskSheet
            link={t('whyAsk')}
            title={t('whyTitle')}
            reasons={[...steps.map((step) => t(`why.${step}`)), t('whyShared')]}
            testId="verify-why"
            onOpen={() => {
                control.track('why', 'open')
                track(ANALYTICS_EVENTS.KYC_PV_WHY_OPENED, { steps: steps.join('+') })
            }}
            onDismiss={() => control.track('why', 'dismiss')}
            onGotIt={() => control.track('why_got_it', 'tap')}
        />
    )
}

/**
 * One or more question steps on one screen. The per-step flow passes one step
 * (its sentences are the heading); add-later passes every open step of a
 * feature. A step with a heading of its own (address, phone, tax,
 * declarations, cpfRecord) shows it in every flow, so it looks the same whatever the
 * provider or feature (Aleks, 2026-11-14); `title` is the heading only for a
 * screen whose step has none. Continue saves each step in order.
 */
export function QuestionStepScreen({
    steps,
    residence,
    feature,
    progress,
    startAtStep,
    startFromEnd,
    title,
    description,
    continueLabel,
    onBack,
    onExit,
    onSaved,
    onSubmitted,
    returned,
    onConflict,
    onContinueWithoutLocal,
    onChangeResidence,
    useDraft,
}: {
    steps: PaperworkVerificationStep[]
    residence: string | null
    feature?: PaperworkQuestionsFeature
    progress?: { current: number; total: number; pages?: number }
    startAtStep?: PaperworkVerificationStepId | null
    startFromEnd?: boolean
    title?: ReactNode
    description?: ReactNode
    continueLabel?: string
    onBack?: () => void
    /** The top-right close: leaves the flow from this screen after "Exit for now?". */
    onExit?: ExitForNow
    onSaved?: (next: PaperworkVerificationStepId | null, values: Record<string, string>) => void
    /** Continue hands the answers over and moves on; the caller saves them behind the next screen. */
    onSubmitted?: (values: Record<string, string>, secondsOnStep: number) => void | Promise<void>
    /** a background save of these steps the server refused, shown on arrival */
    returned?: {
        step?: PaperworkVerificationStepId
        errors?: Record<string, string>
        formError?: AnswerFormError
        message?: string
        focus?: boolean
    }
    onConflict?: (error: AnswerFormError, message?: string) => void
    onContinueWithoutLocal?: () => Promise<void>
    /** The locked country row's "Change your country of residence". */
    onChangeResidence?: () => void
    useDraft?: boolean
}) {
    const t = useTranslations('kyc.paperworkVerification')
    const form = useAnswerForm(steps, feature, residence, returned, useDraft)
    const parentTracking = usePaperworkVerificationTrackingContext()
    const leadStep = steps[0]?.id
    const tracking = useMemo(
        () => ({
            ...(parentTracking ?? {
                flow: feature ? ('add_later' as const) : ('paperwork_verification' as const),
                residence,
            }),
            step: leadStep,
        }),
        [parentTracking, feature, residence, leadStep]
    )
    const track = (event: AnalyticsEvent, properties?: Record<string, unknown>) =>
        trackPaperworkVerification(tracking, event, { steps: stepsLabel(steps), ...properties })
    const screenId = stepsLabel(steps)
    const tapped = (control: string) => trackKycControl({ ctx: tracking, screenId }, control, 'tap')
    const viewedAt = useRef(Date.now())
    const rejections = useRef(0)
    const flagged = useRef(new Set<string>())
    const localAttempts = useRef<Record<string, number>>({})
    const submitting = useRef(false)
    const [handingOff, setHandingOff] = useState(false)
    const [removingLocal, setRemovingLocal] = useState(false)
    const removingRef = useRef(false)
    const removeLocal = async () => {
        if (removingRef.current || form.saving) return
        tapped('continue_without_local')
        removingRef.current = true
        setRemovingLocal(true)
        try {
            await onContinueWithoutLocal?.()
        } catch {
            form.setFormError('retry')
        } finally {
            removingRef.current = false
            setRemovingLocal(false)
        }
    }
    const fields = steps.flatMap((s) => s.fields)
    const pages = questionPages(fields, form.values)
    const pageWithField = (keys: string[]) => pages.findIndex((page) => page.some((field) => keys.includes(field.key)))
    const pageForStep = (id?: PaperworkVerificationStepId | null) =>
        pageWithField(steps.find((step) => step.id === id)?.fields.map((field) => field.key) ?? [])
    const pageForRefusal = (refusal?: typeof returned) => {
        if (refusal?.focus === false) return -1
        const rejected = pageWithField(Object.keys(refusal?.errors ?? {}))
        return rejected >= 0 ? rejected : pageForStep(refusal?.step)
    }
    const [pageIndex, setPage] = useState(() => {
        const rejected = pageForRefusal(returned)
        if (rejected >= 0) return rejected
        return startFromEnd ? pages.length - 1 : Math.max(0, pageForStep(startAtStep))
    })
    const [lastRefusal, setLastRefusal] = useState(returned)
    if (returned !== lastRefusal) {
        setLastRefusal(returned)
        const rejected = pageForRefusal(returned)
        if (rejected >= 0) setPage(rejected)
    }
    const page = Math.min(pageIndex, pages.length - 1)
    // Pages change in the same tap as Continue: a double tap must not land on the next page's controls.
    useStepTapGuard(page)
    const visibleFields = pages[page]
    const pageProgress = progress && {
        current: progress.current + page,
        total: progress.total - (progress.pages ?? 1) + pages.length,
    }
    const single = steps.length === 1 ? steps[0] : null
    const heading = useStepHeading(single ?? steps[0])
    const hintKey = single && !heading ? `hints.${single.id}` : null
    const hint = hintKey && t.has(hintKey as never) ? t(hintKey as never) : null
    // Past three sentences the step uses the smaller heading, so its CTA stays on screen.
    const titled = !!title || !!heading
    const compact = titled || visibleFields.filter(isSentenceField).length > 3
    const tax = fields.find((f) => f.kind === 'taxId')
    const taxCheck = useTaxIdChecker(tax?.checks)
    const taxVerdict = tax ? taxIdVerdict(tax, form.values, taxCheck) : 'valid'
    const [blurred, setBlurred] = useState<ReadonlySet<string>>(() => new Set())
    const taxOutcome = tax ? taxIdOutcome(tax, form.values, taxVerdict, blurred.has(tax.key)) : null
    const blocked = new Set(tax && taxOutcome?.blocks ? [tax.key] : [])
    const complete = stepComplete(visibleFields, form.values, blocked)
    // Shown once the number is whole, or the field is left part-typed; the server's own error wins.
    const shownTaxError = tax && taxOutcome?.error ? { [tax.key]: taxOutcome.error } : {}
    const taxWarning = !!tax && !!taxOutcome?.warning && !form.errors[tax.key]
    const state = fields.find((field) => field.key === 'state' && (field.kind === 'select' || field.kind === 'choice'))
    const stateValue = state ? (form.values[state.key]?.trim() ?? '') : ''
    const shownStateError =
        state && (stateValue || (state.required && blurred.has(state.key))) && !state.options?.includes(stateValue)
            ? { [state.key]: stateValue ? 'invalid_option' : 'required' }
            : {}
    const street = fields.find((field) => field.key === 'street')
    const shortAddress = addressLineTooShort(fields, form.values)
    const showAddressError = street && shortAddress && !!(form.values.street?.trim() || street.value?.trim())
    const formErrors = { ...form.errors }
    if (street?.minAddressLineLength && !shortAddress && formErrors.street === 'too_short') delete formErrors.street
    const errors = {
        ...shownTaxError,
        ...shownStateError,
        ...(showAddressError ? { street: 'too_short' } : {}),
        ...formErrors,
    }

    const previousPage = useRef(page)
    useEffect(() => {
        if (previousPage.current !== page) {
            const scrollable = document.getElementById('scrollable-content') ?? document.scrollingElement
            if (scrollable) scrollable.scrollTop = 0
            previousPage.current = page
        }
        viewedAt.current = Date.now()
        trackPaperworkVerification(tracking, ANALYTICS_EVENTS.KYC_PV_STEP_VIEWED, {
            steps: stepsLabel(steps),
            screen_index: pageProgress?.current ?? null,
            screen_total: pageProgress?.total ?? null,
            field_count: visibleFields.length,
            prefilled_count: visibleFields.filter((f) => !!f.value).length,
        })
        // Once per page visit, independent of changes to its answers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page])

    /** A field the screen itself flags while typed (an ITIN, a phone the check would refuse), once per field and code. */
    const onFieldBlur = (key: string) => {
        const field = fields.find((f) => f.key === key)
        const value = form.values[key]?.trim() ?? ''
        if (!field || (!value && key !== 'state')) return
        setBlurred((current) => (current.has(key) ? current : new Set([...current, key])))
        if (!value) return
        const phone = field.kind === 'phone' ? value.replace(/[\s()-]/g, '') : ''
        const code =
            field.kind === 'phone' && phone.replace(/\D/g, '').length >= 5 && !isE164(phone)
                ? 'invalid_phone'
                : field.kind === 'taxId' && looksLikeItin(field.format, value)
                  ? 'itin_not_accepted'
                  : field.kind === 'taxId' && isZeroTaxId(value)
                    ? 'invalid_tax_id'
                    : field.kind === 'taxId' && (taxVerdict === 'invalid' || taxVerdict === 'incomplete')
                      ? field.format
                          ? 'invalid_tax_id'
                          : 'tax_id_warning'
                      : null
        if (!code) {
            clearLocalVerifyFieldError()
            return
        }
        // Track repeated client-side invalid blurs independently of analytics dedup (`flagged.current`)
        // so genuine multi-attempt verification stalls signal the stuck detector (CUIT/CPF/SSN auto-format in formatTaxId).
        const nextAttempt = (localAttempts.current[key] ?? 0) + 1
        localAttempts.current[key] = nextAttempt
        if (nextAttempt >= 2) {
            noteLocalVerifyFieldError(nextAttempt)
        }
        if (flagged.current.has(`${key}:${code}`)) return
        flagged.current.add(`${key}:${code}`)
        track(ANALYTICS_EVENTS.KYC_PV_FIELD_ERROR, { field: key, code, source: 'typing' })
    }

    const submit = async () => {
        if (!complete || removingRef.current || submitting.current) return
        tapped('continue')
        if (page < pages.length - 1) {
            clearLocalVerifyFieldError()
            setPage(page + 1)
            return
        }
        // A deep link can open a later page. Check the whole form before saving a server step.
        const missing = pages.findIndex((fields) => !stepComplete(fields, form.values, blocked))
        if (missing >= 0) {
            setPage(missing)
            return
        }
        submitting.current = true
        const seconds = secondsSince(viewedAt.current)
        track(ANALYTICS_EVENTS.KYC_PV_STEP_SUBMITTED, { seconds_on_step: seconds, rejected_before: rejections.current })
        try {
            if (onSubmitted) {
                setHandingOff(true)
                await onSubmitted(form.values, seconds)
                return
            }
            const outcome = await form.save()
            trackSaveOutcome(track, outcome, {
                seconds: secondsSince(viewedAt.current),
                rejectedBefore: rejections.current,
            })
            if (outcome.ok) {
                onSaved?.(outcome.next, form.values)
                return
            }
            if (outcome.rejected) {
                rejections.current += 1
                const rejected = pageForRefusal({ step: outcome.rejected.step, errors: outcome.rejected.errors })
                if (rejected >= 0) setPage(rejected)
            }
            if (outcome.error && outcome.error !== 'retry') onConflict?.(outcome.error, outcome.message)
        } finally {
            submitting.current = false
            setHandingOff(false)
        }
    }

    const back =
        page > 0 || onBack
            ? () => {
                  if (submitting.current) return
                  track(ANALYTICS_EVENTS.KYC_PV_BACK, { seconds_on_step: secondsSince(viewedAt.current) })
                  if (page > 0) setPage(page - 1)
                  else onBack?.()
              }
            : undefined
    const changeResidence = onChangeResidence
        ? () => {
              if (submitting.current) return
              track(ANALYTICS_EVENTS.KYC_PV_RESIDENCE_CHANGE_OPENED)
              onChangeResidence()
          }
        : undefined
    // as Back: a save on its way finishes first, or its answer would land on a flow the user has left
    const exit: ExitForNow | undefined = onExit
        ? (cancelled, warned) => (submitting.current ? undefined : onExit(cancelled, warned))
        : undefined

    return (
        <PaperworkVerificationTrackingProvider value={tracking}>
            <KycControlScreenProvider value={screenId}>
                <VerifyQuestionLayout
                    progress={pageProgress}
                    onBack={back}
                    close={
                        exit && (
                            <ExitButton
                                onExit={exit}
                                progressSaved={leavingKeepsAnswers(fields, form.values, !!returned)}
                            />
                        )
                    }
                    footer={
                        <VerifyFooter
                            actions={
                                <Button
                                    shadowSize="4"
                                    className="w-full"
                                    onClick={() => void submit()}
                                    disabled={!complete || form.saving || handingOff || removingLocal}
                                    loading={form.saving || handingOff}
                                    data-testid="verify-continue"
                                >
                                    {taxWarning ? t('taxConfirm') : (continueLabel ?? t('continue'))}
                                </Button>
                            }
                            secondary={<WhyWeAsk steps={steps.map(whyKeyOf)} />}
                        >
                            {onContinueWithoutLocal &&
                                Object.values(form.errors).includes('us_citizen_not_supported') && (
                                    <Button
                                        variant="secondary"
                                        className="w-full"
                                        onClick={() => void removeLocal()}
                                        loading={removingLocal}
                                        disabled={removingLocal || form.saving}
                                    >
                                        {t('continueWithoutLocal')}
                                    </Button>
                                )}
                            {(form.formMessage || form.formError) && (
                                <Callout priority="error" className="w-full text-left" data-testid="verify-form-error">
                                    {form.formMessage ??
                                        (form.formError && t(FORM_ERROR_KEYS[form.formError] as never))}
                                </Callout>
                            )}
                        </VerifyFooter>
                    }
                >
                    {heading ? (
                        <SetupTitleBlock title={heading.title} description={heading.description} size="s" />
                    ) : (
                        title && <SetupTitleBlock title={title} description={description} size="s" />
                    )}
                    <form
                        className="contents"
                        onSubmit={(e) => {
                            e.preventDefault()
                            void submit()
                        }}
                    >
                        <QuestionFields
                            fields={visibleFields}
                            formFields={fields}
                            values={form.values}
                            errors={errors}
                            residence={residence}
                            onChange={(key, value) => {
                                if (!submitting.current) form.change(key, value)
                            }}
                            onFieldBlur={onFieldBlur}
                            onChangeResidence={changeResidence}
                            sentenceSize={compact ? 's' : 'm'}
                            sentencesAsHeading={!titled}
                            phonePartner={phonePartner(steps)}
                            taxIdInTitle={heading?.namesTaxId}
                            sections={steps.map((s) => ({ id: s.id, keys: s.fields.map((f) => f.key) }))}
                        />
                        {/* Return on the last typed field submits, as the CTA does. */}
                        <button type="submit" className="sr-only" aria-hidden tabIndex={-1} />
                    </form>
                    {taxWarning && (
                        <Callout priority="attention" className="w-full text-left" data-testid="verify-tax-warning">
                            {t('taxWarning')}
                        </Callout>
                    )}
                    {hint && (
                        <p className="flex items-start gap-2 text-body-s leading-5 text-foreground-secondary">
                            <Icon name="info" size={16} className="mt-0.5 shrink-0" />
                            {hint}
                        </p>
                    )}
                </VerifyQuestionLayout>
            </KycControlScreenProvider>
        </PaperworkVerificationTrackingProvider>
    )
}
