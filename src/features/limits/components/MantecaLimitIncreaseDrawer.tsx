'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { BulletList } from '@/components/0_Bruddle/BulletList'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { Field } from '@/components/0_Bruddle/Field'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Textarea } from '@/components/0_Bruddle/Textarea'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import Card from '@/components/Global/Card'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { useAuth } from '@/context/authContext'
import { useModalsContext } from '@/context/ModalsContext'
import { DocumentPicker } from '@/features/information-requests/components/DocumentPicker'
import { useMantecaLimitIncrease } from '@/hooks/useMantecaLimitIncrease'
import {
    isMantecaLimitInProgress,
    MANTECA_LIMIT_COMMENT_MAX,
    MANTECA_LIMIT_MAX_FILES,
    type MantecaLimitIncreaseGeo,
    type MantecaLimitIncreaseSubmitOutcome,
    type MantecaLimitIncreaseTriggerSource,
} from '@/services/manteca-limit-increase'
import {
    forgetLimitIncreaseCommentDraft,
    keepLimitIncreaseCommentDraft,
    mergePickedLimitFiles,
    prepareLimitIncreaseFiles,
    readLimitIncreaseCommentDraft,
    type LimitFileProblem,
} from '../mantecaLimitIncreaseDraft'
import { floorLimitToTwoDecimals, formatAmountWithCurrency, LIMITS_COPY, MANTECA_UNLIMITED_THRESHOLD } from '../utils'

export type MantecaLimitIncreaseDrawerView =
    | 'loading'
    | 'load_error'
    | 'upload'
    | 'under_review'
    | 'approved'
    | 'rejected'
    | 'upload_failed'
    | 'ineligible'

export interface MantecaLimitIncreaseDrawerProps {
    open: boolean
    geo?: MantecaLimitIncreaseGeo | null
    triggerSource?: MantecaLimitIncreaseTriggerSource
    onClose: () => void
}

function resolveDrawerView(params: {
    isLoading: boolean
    isLoadError: boolean
    featureEnabled: boolean
    eligible: boolean
    requestId: string | null | undefined
    requestStatus: string | null | undefined
    submittedRequestId: string | null
    forceUploadForm: boolean
}): MantecaLimitIncreaseDrawerView {
    if (params.isLoading) return 'loading'
    if (params.isLoadError) return 'load_error'

    const isTerminalLive =
        params.requestStatus === 'APPROVED' ||
        params.requestStatus === 'REJECTED' ||
        params.requestStatus === 'UPLOAD_FAILED'
    const hasTerminalForSubmitted =
        !!params.submittedRequestId && params.requestId === params.submittedRequestId && isTerminalLive

    // Live terminal decision for our just-submitted request overrides the local latch immediately;
    // while the status refetch is still returning an older request id, keep showing under_review.
    if (
        isMantecaLimitInProgress(params.requestStatus as never) ||
        (!!params.submittedRequestId && !hasTerminalForSubmitted)
    ) {
        return 'under_review'
    }
    if (params.forceUploadForm && params.featureEnabled && params.eligible) return 'upload'
    if (params.requestStatus === 'APPROVED') return 'approved'
    if (params.requestStatus === 'REJECTED') return 'rejected'
    if (params.requestStatus === 'UPLOAD_FAILED') return 'upload_failed'
    if (!params.featureEnabled || !params.eligible) return 'ineligible'
    return 'upload'
}

function formatApprovedLimit(amount: string | null | undefined, currency: string | null | undefined): string | null {
    if (!amount || !currency) return null
    const parsed = parseFloat(amount)
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed >= MANTECA_UNLIMITED_THRESHOLD) return null
    const displayCurrency = currency.toUpperCase() === 'USDT' ? 'USD' : currency.toUpperCase()
    return formatAmountWithCurrency(floorLimitToTwoDecimals(amount, parsed), displayCurrency)
}

/**
 * In-app Manteca proof-of-funds upload & review status drawer (TASK-26141).
 * Mounted once in VerificationDrawerHost and opened via `?drawer=manteca-limit-increase&geo=AR|BR`.
 * Reuses Bridge RFI's DocumentPicker (`ph-mask ph-sensitive`) and stores optional note drafts in
 * sessionStorage only — never in the URL.
 */
export function MantecaLimitIncreaseDrawer({
    open,
    geo,
    triggerSource = 'user_initiated',
    onClose,
}: MantecaLimitIncreaseDrawerProps) {
    const t = useTranslations('limits.increaseDrawer')
    const tProvider = useTranslations('limits.provider')
    const tCommon = useTranslations('common')
    const format = useFormatter()
    const noteId = useId()
    const { user } = useAuth()
    const userId = user?.user?.userId
    const { openSupportWithMessage } = useModalsContext()
    const limitIncrease = useMantecaLimitIncrease({ geo, enabled: open })
    const { invalidateLimits } = limitIncrease

    const resolvedGeo: MantecaLimitIncreaseGeo = geo ?? limitIncrease.data?.geo ?? 'AR'

    const [files, setFiles] = useState<File[]>([])
    const [fileError, setFileError] = useState<LimitFileProblem | null>(null)
    const [comment, setComment] = useState('')
    const [submitError, setSubmitError] = useState<string | null>(null)
    const [forceUploadForm, setForceUploadForm] = useState(false)
    const [submittedRequestId, setSubmittedRequestId] = useState<string | null>(null)
    const [isLocalSubmitting, setIsLocalSubmitting] = useState(false)

    // Synchronous lock against rapid double-taps (R2-F25) and session generation counter so
    // late-resolving responses after close or geo switch cannot mutate the next view (R2-F22).
    const submittingRef = useRef(false)
    const sessionGenRef = useRef(0)

    useEffect(() => {
        sessionGenRef.current += 1
        submittingRef.current = false
        setIsLocalSubmitting(false)
        setFiles([])
        setFileError(null)
        setSubmitError(null)
        setForceUploadForm(false)
        setSubmittedRequestId(null)
        if (open) {
            setComment(readLimitIncreaseCommentDraft(userId, resolvedGeo))
        }
    }, [open, userId, resolvedGeo])

    const view = resolveDrawerView({
        isLoading: limitIncrease.isLoading && !limitIncrease.data,
        isLoadError: limitIncrease.isError && !limitIncrease.data,
        featureEnabled: limitIncrease.featureEnabled,
        eligible: limitIncrease.eligible,
        requestId: limitIncrease.request?.id,
        requestStatus: limitIncrease.request?.status,
        submittedRequestId,
        forceUploadForm,
    })

    // Refresh limits automatically whenever the user views an approved decision.
    useEffect(() => {
        if (open && view === 'approved') {
            void invalidateLimits()
        }
    }, [open, view, invalidateLimits])

    const canStartNewUpload = limitIncrease.featureEnabled && limitIncrease.eligible
    const isBusy = isLocalSubmitting || limitIncrease.isSubmitting

    const handleOpenUploadForm = () => {
        if (!canStartNewUpload) return
        setSubmittedRequestId(null)
        setSubmitError(null)
        setForceUploadForm(true)
    }

    const handleCommentChange = (next: string) => {
        const clipped = next.slice(0, MANTECA_LIMIT_COMMENT_MAX)
        setComment(clipped)
        keepLimitIncreaseCommentDraft(userId, resolvedGeo, clipped)
    }

    const handleAddFiles = (picked: File[]) => {
        if (isBusy) return
        const merged = mergePickedLimitFiles(files, picked)
        setFiles(merged.files)
        setFileError(merged.error)
        setSubmitError(null)
    }

    const handleRemoveFile = (index: number) => {
        if (isBusy) return
        setFiles((prev) => prev.filter((_, i) => i !== index))
        setFileError(null)
        setSubmitError(null)
    }

    const errorCopyForOutcome = (outcome: Exclude<MantecaLimitIncreaseSubmitOutcome, { ok: true }>): string => {
        if (outcome.kind === 'validation') {
            switch (outcome.error) {
                case 'unreadable_pdf':
                    return t('errors.unreadablePdf')
                case 'merged_file_too_large':
                    return t('errors.mergedTooLarge')
                case 'invalid_comment':
                    return t('errors.invalidComment')
                default:
                    return t('errors.invalidFiles')
            }
        }
        if (outcome.kind === 'conflict') {
            return outcome.error === 'too_many_pending' ? t('errors.tooManyPending') : t('errors.alreadyInProgress')
        }
        if (outcome.kind === 'unavailable') {
            return outcome.error === 'provider_paused' ? t('errors.providerPaused') : t('errors.providerUnavailable')
        }
        if (outcome.kind === 'ineligible') {
            return t('errors.ineligible')
        }
        return t('errors.unknown')
    }

    const handleSubmit = async () => {
        if (files.length === 0 || submittingRef.current || limitIncrease.isSubmitting) return
        submittingRef.current = true
        setIsLocalSubmitting(true)
        setSubmitError(null)
        const gen = sessionGenRef.current
        const submitGeo = resolvedGeo
        try {
            const prepared = await prepareLimitIncreaseFiles(files)
            if (sessionGenRef.current !== gen) return
            if (!prepared.ok) {
                setSubmitError(t('errors.heicMultiUnsupported'))
                return
            }

            const outcome = await limitIncrease.submit({
                geo: submitGeo,
                triggerSource,
                userComment: comment.trim() || undefined,
                files: prepared.files,
            })
            if (sessionGenRef.current !== gen) return
            if (outcome.ok) {
                forgetLimitIncreaseCommentDraft(userId, submitGeo)
                setFiles([])
                setComment('')
                setForceUploadForm(false)
                setSubmittedRequestId(outcome.data.id)
                return
            }
            if (outcome.kind === 'conflict' && outcome.error === 'already_in_progress') {
                setForceUploadForm(false)
                setSubmittedRequestId(outcome.requestId ?? 'in-progress')
                return
            }
            setSubmitError(errorCopyForOutcome(outcome))
        } finally {
            if (sessionGenRef.current === gen) {
                submittingRef.current = false
                setIsLocalSubmitting(false)
            }
        }
    }

    const handleContactSupport = () => {
        onClose()
        openSupportWithMessage(LIMITS_COPY.SUPPORT_MESSAGE)
    }

    const checklistItems =
        resolvedGeo === 'BR'
            ? [t('checklist.br.payslip'), t('checklist.br.irpf'), t('checklist.br.bankOrAssets')]
            : [
                  t('checklist.ar.employee'),
                  t('checklist.ar.monotributista'),
                  t('checklist.ar.autonomo'),
                  t('checklist.ar.foreign'),
              ]

    const approvedFormatted = formatApprovedLimit(
        limitIncrease.request?.approvedAmount,
        limitIncrease.request?.approvedCurrency ?? limitIncrease.data?.limits?.currency
    )
    const monthlyUpdated = formatApprovedLimit(
        limitIncrease.data?.limits?.monthlyLimit,
        limitIncrease.data?.limits?.currency
    )
    const yearlyUpdated = formatApprovedLimit(
        limitIncrease.data?.limits?.yearlyLimit,
        limitIncrease.data?.limits?.currency
    )

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent className="py-4" accessibleTitle={t('title')}>
                <div className="flex flex-col gap-4" data-testid="manteca-limit-increase-drawer" data-view={view}>
                    {view === 'loading' && (
                        <div className="flex flex-col gap-4" aria-busy data-testid="manteca-limit-increase-loading">
                            <div className="h-6 w-48 animate-pulse rounded bg-background-skeleton" />
                            <div className="h-24 w-full animate-pulse rounded bg-background-skeleton" />
                            <div className="h-14 w-full animate-pulse rounded bg-background-skeleton" />
                        </div>
                    )}

                    {view === 'load_error' && (
                        <div
                            className="flex flex-col items-center gap-4 text-center"
                            data-testid="manteca-limit-increase-load-error"
                        >
                            <IconBubble icon="alert" color="yellow" />
                            <TitleBlock
                                align="center"
                                title={t('loadError.title')}
                                description={t('loadError.description')}
                            />
                            <Button
                                variant="primary"
                                className="w-full"
                                onClick={() => void limitIncrease.refetch()}
                                data-testid="manteca-limit-increase-load-retry"
                            >
                                {tCommon('tryAgain')}
                            </Button>
                            <div className="mt-2 flex justify-center">
                                <LinkButton onClick={handleContactSupport}>{t('contactSupport')}</LinkButton>
                            </div>
                        </div>
                    )}

                    {view === 'upload' && (
                        <>
                            <DrawerHeader className="p-0 text-left">
                                <DrawerTitle>{t('title')}</DrawerTitle>
                            </DrawerHeader>
                            <p className="text-body-s text-foreground-secondary">{t('intro')}</p>

                            <Card position="solo" className="space-y-3 p-4">
                                <p className="text-label-l text-foreground-primary">{t('acceptedTitle')}</p>
                                <BulletList items={checklistItems} size="s" />
                            </Card>

                            {resolvedGeo === 'AR' && (
                                <Callout priority="attention" data-testid="manteca-limit-ar-warning">
                                    {t('checklist.ar.notAccepted')}
                                </Callout>
                            )}

                            <DocumentPicker
                                files={files}
                                canAdd={files.length < MANTECA_LIMIT_MAX_FILES}
                                error={fileError === 'too_many' ? null : fileError}
                                errorText={
                                    fileError === 'too_many'
                                        ? t('errors.tooManyFiles', { max: format.number(MANTECA_LIMIT_MAX_FILES) })
                                        : null
                                }
                                disabled={isBusy}
                                onAdd={handleAddFiles}
                                onRemove={handleRemoveFile}
                                ruleText={t('pickerRule')}
                                slotTitle={t('pickerTitle')}
                            />

                            <Field
                                htmlFor={noteId}
                                label={t('noteLabel')}
                                helper={t('noteCounter', {
                                    count: format.number(comment.length),
                                    max: format.number(MANTECA_LIMIT_COMMENT_MAX),
                                })}
                            >
                                <Textarea
                                    id={noteId}
                                    className="ph-mask ph-sensitive"
                                    value={comment}
                                    disabled={isBusy}
                                    maxLength={MANTECA_LIMIT_COMMENT_MAX}
                                    placeholder={t('notePlaceholder')}
                                    onChange={(event) => handleCommentChange(event.target.value)}
                                    data-testid="manteca-limit-increase-comment"
                                />
                            </Field>

                            {submitError && (
                                <Callout priority="error" data-testid="manteca-limit-increase-error">
                                    {submitError}
                                </Callout>
                            )}

                            <Button
                                variant="primary"
                                className="w-full"
                                disabled={files.length === 0 || isBusy}
                                loading={isBusy}
                                onClick={() => void handleSubmit()}
                                data-testid="manteca-limit-increase-submit"
                            >
                                {t('submitCta')}
                            </Button>
                        </>
                    )}

                    {view === 'under_review' && (
                        <div
                            className="flex flex-col items-center gap-4 text-center"
                            data-testid="manteca-limit-increase-under-review"
                        >
                            <IconBubble icon="clock" color="yellow" />
                            <TitleBlock
                                align="center"
                                title={t('underReview.title')}
                                description={t('underReview.description')}
                            />
                            <Button variant="primary" className="w-full" onClick={onClose}>
                                {tCommon('gotIt')}
                            </Button>
                        </div>
                    )}

                    {view === 'approved' && (
                        <div
                            className="flex flex-col items-center gap-4 text-center"
                            data-testid="manteca-limit-increase-approved"
                        >
                            <IconBubble icon="check" color="green" />
                            <TitleBlock
                                align="center"
                                title={t('approved.title')}
                                description={
                                    approvedFormatted
                                        ? t('approved.descriptionWithAmount', { amount: approvedFormatted })
                                        : t('approved.description')
                                }
                            />
                            {(monthlyUpdated || yearlyUpdated) && (
                                <Card position="solo" className="space-y-2 w-full p-4 text-left">
                                    {monthlyUpdated && (
                                        <div className="flex items-center justify-between text-body-s">
                                            <span className="text-foreground-secondary">
                                                {t('approved.monthlyLimit')}
                                            </span>
                                            <span className="font-medium text-foreground-primary">
                                                {monthlyUpdated}
                                            </span>
                                        </div>
                                    )}
                                    {yearlyUpdated && (
                                        <div className="flex items-center justify-between text-body-s">
                                            <span className="text-foreground-secondary">
                                                {t('approved.yearlyLimit')}
                                            </span>
                                            <span className="font-medium text-foreground-primary">{yearlyUpdated}</span>
                                        </div>
                                    )}
                                </Card>
                            )}
                            <Button variant="primary" className="w-full" onClick={onClose}>
                                {tCommon('gotIt')}
                            </Button>
                            {canStartNewUpload && (
                                <Button
                                    variant="secondary"
                                    className="w-full"
                                    onClick={handleOpenUploadForm}
                                    data-testid="manteca-limit-increase-request-more"
                                >
                                    {tProvider('requestHigherLimit')}
                                </Button>
                            )}
                        </div>
                    )}

                    {view === 'rejected' && (
                        <div
                            className="flex flex-col items-center gap-4 text-center"
                            data-testid="manteca-limit-increase-rejected"
                        >
                            <IconBubble icon="alert" color="yellow" />
                            <TitleBlock
                                align="center"
                                title={t('rejected.title')}
                                description={t('rejected.description')}
                            />
                            {limitIncrease.request?.rejectionComment && (
                                <Callout
                                    priority="info"
                                    title={t('rejected.feedbackTitle')}
                                    className="ph-mask ph-sensitive w-full text-left"
                                    data-testid="manteca-limit-increase-rejection-comment"
                                >
                                    {limitIncrease.request.rejectionComment}
                                </Callout>
                            )}
                            {canStartNewUpload ? (
                                <>
                                    <Button
                                        variant="primary"
                                        className="w-full"
                                        onClick={handleOpenUploadForm}
                                        data-testid="manteca-limit-increase-reupload"
                                    >
                                        {t('rejected.uploadNewCta')}
                                    </Button>
                                    <div className="mt-2 flex justify-center">
                                        <LinkButton onClick={handleContactSupport}>{t('contactSupport')}</LinkButton>
                                    </div>
                                </>
                            ) : (
                                <Button variant="primary" className="w-full" onClick={handleContactSupport}>
                                    {t('contactSupport')}
                                </Button>
                            )}
                        </div>
                    )}

                    {view === 'upload_failed' && (
                        <div
                            className="flex flex-col items-center gap-4 text-center"
                            data-testid="manteca-limit-increase-upload-failed"
                        >
                            <IconBubble icon="alert" color="red" />
                            <TitleBlock
                                align="center"
                                title={t('uploadFailed.title')}
                                description={t('uploadFailed.description')}
                            />
                            {canStartNewUpload ? (
                                <>
                                    <Button
                                        variant="primary"
                                        className="w-full"
                                        onClick={handleOpenUploadForm}
                                        data-testid="manteca-limit-increase-retry"
                                    >
                                        {t('uploadFailed.retryCta')}
                                    </Button>
                                    <div className="mt-2 flex justify-center">
                                        <LinkButton onClick={handleContactSupport}>{t('contactSupport')}</LinkButton>
                                    </div>
                                </>
                            ) : (
                                <Button variant="primary" className="w-full" onClick={handleContactSupport}>
                                    {t('contactSupport')}
                                </Button>
                            )}
                        </div>
                    )}

                    {view === 'ineligible' && (
                        <div
                            className="flex flex-col items-center gap-4 text-center"
                            data-testid="manteca-limit-increase-ineligible"
                        >
                            <IconBubble icon="info" color="blue" />
                            <TitleBlock
                                align="center"
                                title={t('ineligible.title')}
                                description={
                                    limitIncrease.data?.ineligibleReason === 'provider_paused'
                                        ? t('errors.providerPaused')
                                        : t('ineligible.description')
                                }
                            />
                            <Button variant="primary" className="w-full" onClick={handleContactSupport}>
                                {t('contactSupport')}
                            </Button>
                            <div className="mt-2 flex justify-center">
                                <LinkButton onClick={onClose}>{tCommon('gotIt')}</LinkButton>
                            </div>
                        </div>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
