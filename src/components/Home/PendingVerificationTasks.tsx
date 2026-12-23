'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import Carousel from '@/components/Global/Carousel'
import { Icon } from '@/components/Global/Icons/Icon'
import { BridgeTosStep } from '@/components/Kyc/BridgeTosStep'
import { BridgeSelfieChoiceDrawer } from '@/components/Kyc/BridgeSelfieChoiceDrawer'
import { useAuth } from '@/context/authContext'
import { USER } from '@/constants/query.consts'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { applyBridgeTosAccepted, useAcceptedBridgeTosKeys } from '@/hooks/useBridgeTosAccepted'
import { useOptionalQueryClient } from '@/hooks/useOptionalQueryClient'
import { useCapabilities } from '@/hooks/useCapabilities'
import { bridgeTosCountryForAction } from '@/utils/bridge-tos.utils'
import { useDocumentRequestFlow } from '@/hooks/useDocumentRequestFlow'
import type { NextAction } from '@/types/capabilities'
import {
    bankInformationRequestTask,
    bridgeTaskDismissalKey,
    bridgeDocumentActionKey,
    cardDocumentTaskKind,
    INFORMATION_REQUEST_BANK_TASK_KEY,
    isBridgeDocumentTask,
    isCardDocumentTask,
    bridgeDocumentTaskEntry,
    bridgeDocumentTaskProvider,
    offersBridgeSelfie,
    selectBridgeTasks,
    selectHomeTasks,
} from '@/utils/bridge-tasks.utils'
import { informationRequestHref } from '@/features/information-requests/informationRequestRoutes'
import { formatEffectiveDate } from '@/utils/format.utils'
import { getUserPreferences, updateUserPreferences } from '@/utils/general.utils'
import Card from '../Global/Card'
import { kycActionCtaKey, kycActionTitleKey } from '@/utils/kyc-action-copy.utils'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import { ADDITIONAL_VERIFICATION_ROUTE } from '@/constants/kyc.consts'
import { useAttentionFlows } from '@/features/attention/surfaces/AttentionFlowContext'
import { bumpJourneyEpoch } from '@/features/attention/journeyEpoch'
import { isDismissibleHomeTask as isDismissibleTask, visibleHomeTasks } from '@/features/attention/taskVisibility'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { homeDueTasks } from '@/features/home/homeVerification'
import { UNKNOWN_REPORT } from '@/features/kyc-features/report'

// Currencies whose corridor a hosted-verification task can NAME. The backend
// sets `NextAction.currency` on the bridge-hosted catch-all; anything outside
// this set falls back to the generic "bank transfers" copy.
type CorridorCurrency = 'USD' | 'EUR' | 'GBP' | 'MXN'
const CORRIDOR_CURRENCIES = new Set<string>(['USD', 'EUR', 'GBP', 'MXN'])

// Advisory ToS and hosted tasks can be dismissed. The document request cannot:
// it reaches this card only in its final week, and the bank-screen notice sends
// the user here to complete it.

/**
 * Home card listing the user's pending Bridge verification tasks — the in-app
 * mirror of Bridge's "additional verification needed" dashboard state. Reads
 * top-level capability `nextActions` (NOT rail gates), so it also catches the
 * orphan actions no rail references (both blocking hosted tasks and advisory
 * future-dated ones) and sidesteps ActivationCTAs' can-already-transact
 * stand-down. A blocking hosted task itself stands down while a Bridge rail
 * carries a native step (selectBridgeTasks) — the native step is the one that
 * can clear the requirement. Renders nothing when no task is pending. Multiple tasks render
 * as full-width horizontal carousel slides (same embla setup as
 * HomeCarouselCTA); a single task looks identical to a static card.
 *
 * A future-dated `sumsub` task (Bridge asks for one more document by a date;
 * the rails keep working until then) starts the document flow right here. Bank
 * screens only show a heads-up and never hold a transfer for it. On Home it is
 * a large card only in its final week; before that it is a small carousel slide
 * (selectHomeTasks). The Sumsub modals stay mounted after the task disappears,
 * so a flow in progress survives the list refetching. A failed start shows its
 * error in the slide, never a silent no-op.
 *
 * On Home it also carries the card application's document request
 * (selectCardDocumentTask). That task opens /card, which holds the upload.
 *
 * Home shows one CTA surface at a time: this card, or `whenEmpty` (the carousel
 * or the activation card) when no task is visible — never both.
 *
 * The ToS flow is SNAPSHOTTED at tap time: the task list re-derives from every
 * user refetch (~4s auto-refresh while rails are pending), and the open modal
 * must survive its task disappearing mid-flow — the card hides, the flow keeps
 * running. The hosted flow hands off to the vendor, so it goes through the
 * additional-verification screen first (see AdditionalVerificationView).
 *
 * `placement="home"`: each ADVISORY (future-dated) slide carries
 * its own X that dismisses ONLY that task — the other slides stay. Dismissals
 * persist per task FINGERPRINT (key + requirement + due state, see
 * bridgeTaskDismissalKey), so a task that changes substance re-surfaces
 * despite an old dismissal. BLOCKING (due-now) tasks are never dismissible
 * and ignore stored fingerprints — their fingerprint is constant over time,
 * and their rails are gated NOW; the Profile → Unlocked regions mount is
 * non-dismissible for everything.
 */
type PendingTasksProps = {
    placement?: 'home' | 'profile'
    /** rendered in place of the card when no task is visible (Home: the carousel or the activation card) */
    whenEmpty?: ReactNode
    /**
     * Home: `whenEmpty` is the carousel, which carries a document request before
     * its final week. When it is not (the activation card), or when another task
     * card hides it, this card carries the request instead, so it stays reachable.
     */
    whenEmptyShowsDocumentRequest?: boolean
    /** Home after onboarding: the bank document request in the account's words (spec 6.2), from VerificationDueSurface */
    accountStep?: { description: string; cta: string; detailsLabel: string; detailsHref: string } | null
}

export default function PendingVerificationTasks(props: PendingTasksProps) {
    const flows = useAttentionFlows()
    return flows ? (
        <PendingTasksContent {...props} documentFlow={flows.document} hostedFlows={flows} />
    ) : (
        <StandalonePendingTasks {...props} />
    )
}

function StandalonePendingTasks(props: PendingTasksProps) {
    const documentFlow = useDocumentRequestFlow()
    return <PendingTasksContent {...props} documentFlow={documentFlow} />
}

function PendingTasksContent({
    placement = 'profile',
    whenEmpty = null,
    whenEmptyShowsDocumentRequest = false,
    accountStep,
    documentFlow,
    hostedFlows,
}: PendingTasksProps & {
    documentFlow: ReturnType<typeof useDocumentRequestFlow>
    hostedFlows?: NonNullable<ReturnType<typeof useAttentionFlows>>
}) {
    const dismissible = placement === 'home'
    const t = useTranslations('home')
    const tCard = useTranslations('card')
    const tKyc = useTranslations('kyc')
    const tIdentity = useTranslations('identity')
    const tVerification = useTranslations('verification')
    const { nextActions, capabilities } = useCapabilities()
    const queryClient = useOptionalQueryClient()
    const locale = useLocale()
    const { user } = useAuth()
    const [localTosTask, setLocalTosTask] = useState<NextAction | null>(null)
    // The proof of address Bridge also takes as a selfie: Continue opens the two ways.
    const [choiceTask, setChoiceTask] = useState<NextAction | null>(null)
    const activeTosTask = hostedFlows ? hostedFlows.tosTask : localTosTask
    const setActiveTosTask = hostedFlows ? hostedFlows.setTosTask : setLocalTosTask
    const router = useRouter()
    // Stored dismissals, tagged with the user they were loaded for
    // (localStorage is unreadable during SSR, hence the post-render effect).
    // The dismissible mount must not paint until the CURRENT user's entry is
    // hydrated: an empty list would flash already-dismissed tasks, and an
    // untagged list would leak the previous user's dismissals for one render
    // after a logout/login.
    const [storedDismissals, setStoredDismissals] = useState<{ forUserId: string; keys: string[] } | null>(null)

    const userId = user?.user?.userId
    const acceptedTosKeys = useAcceptedBridgeTosKeys(userId)
    const report = applyBridgeTosAccepted(capabilities.features, nextActions, acceptedTosKeys)
    const homeTasks = placement === 'home' ? selectHomeTasks(nextActions, report) : null
    // Home: an account's own step shows only while no account works (TASK-25133, spec 6.2)
    const rawBaseTasks = homeTasks
        ? homeDueTasks(homeTasks.largeTasks, report ?? UNKNOWN_REPORT)
        : selectBridgeTasks(nextActions, report)
    const baseTasks = rawBaseTasks.filter((task) => !(task.kind === 'accept-tos' && acceptedTosKeys.has(task.key)))
    const bankRequest = report?.bank.informationRequest
    const profileInfoTask = placement === 'profile' ? bankInformationRequestTask(report) : null
    const tasks = profileInfoTask ? [...baseTasks, profileInfoTask] : baseTasks
    const isInformationRequestTask = useCallback(
        (task: NextAction) => task.key === INFORMATION_REQUEST_BANK_TASK_KEY,
        []
    )
    useEffect(() => {
        if (!dismissible || !userId) return
        // Pre-fingerprint native builds (≤1.0.50) persisted this preference as a
        // comma-joined STRING of task keys. Those dismissals can't be mapped to
        // fingerprints, so drop them (the card resurfaces once) — without the
        // guard a later dismiss would spread the string char-by-char into the
        // stored array.
        const stored = getUserPreferences(userId)?.pendingVerificationTasksDismissed
        setStoredDismissals({
            forUserId: userId,
            keys: Array.isArray(stored) ? stored : [],
        })
    }, [dismissible, userId])

    // Hydrated only when the stored entry belongs to the current user.
    const dismissedKeys = storedDismissals && storedDismissals.forUserId === userId ? storedDismissals.keys : null

    const handleDismissTask = useCallback(
        (task: NextAction) => {
            if (!userId) return
            const saved = getUserPreferences(userId)?.pendingVerificationTasksDismissed
            const keys = Array.isArray(saved) ? saved : []
            const next = [...new Set([...keys, bridgeTaskDismissalKey(task)])]
            updateUserPreferences(userId, { pendingVerificationTasksDismissed: next })
            setStoredDismissals({ forUserId: userId, keys: next })
            bumpJourneyEpoch()
        },
        [userId]
    )

    // Only ADVISORY (future-dated) tasks honor dismissals. A blocking task's
    // fingerprint is constant over time (`accept-tos||due-now`), so an old
    // stored dismissal would silently hide a NEW same-variant requirement
    // months later while the user's rails are gated — and for the orphan
    // bridge-hosted task this card is the only actionable surface outside
    // Profile (/code-review 08-04). Blocking tasks therefore always render;
    // advisory ones hold the first paint until stored dismissals hydrate
    // (an empty list would flash already-dismissed slides).
    const visibleLargeTasks = !dismissible
        ? tasks
        : dismissedKeys === null
          ? tasks.filter((task) => !isDismissibleTask(task))
          : visibleHomeTasks(tasks, dismissedKeys)
    const documentSlide = homeTasks?.documentSlide
    const visibleTasks =
        documentSlide && (!whenEmptyShowsDocumentRequest || visibleLargeTasks.length > 0)
            ? [...visibleLargeTasks, documentSlide]
            : visibleLargeTasks

    const taskReason = useCallback(
        (task: NextAction) => {
            if (!isBridgeDocumentTask(task)) return undefined
            const entry = bridgeDocumentTaskEntry(task, nextActions, report)
            return entry?.reason ? { code: entry.reason, userMessage: entry.message ?? '' } : undefined
        },
        [nextActions, report]
    )

    const isSelfieChoice = useCallback(
        (task: NextAction) => isBridgeDocumentTask(task) && offersBridgeSelfie(task, nextActions),
        [nextActions]
    )

    const handleOpenTask = useCallback(
        (task: NextAction) => {
            if (bankRequest && isInformationRequestTask(task)) {
                router.push(informationRequestHref(bankRequest.id))
                return
            }
            if (isSelfieChoice(task)) {
                setChoiceTask(task)
                return
            }
            if (isCardDocumentTask(task)) {
                router.push('/card')
                return
            }
            if (task.kind === 'accept-tos') {
                setActiveTosTask(task)
                return
            }
            if (task.kind === 'sumsub') {
                const provider = isBridgeDocumentTask(task)
                    ? bridgeDocumentTaskProvider(task, nextActions, report)
                    : undefined
                documentFlow.start(task, taskReason(task)?.code, provider)
                return
            }
            // The hosted flow gets its own screen first. It runs at the vendor,
            // in a browser we don't control, and keeps no partial progress — a
            // user who leaves mid-check to find a document restarts from step
            // one. That is a page's worth of prep, and it owns the handoff.
            router.push(ADDITIONAL_VERIFICATION_ROUTE)
        },
        [
            bankRequest,
            isInformationRequestTask,
            router,
            documentFlow,
            taskReason,
            setActiveTosTask,
            isSelfieChoice,
            nextActions,
            report,
        ]
    )

    const closeTos = useCallback(() => setActiveTosTask(null), [setActiveTosTask])
    const handleTosAccepted = useCallback(() => {
        void queryClient?.invalidateQueries({ queryKey: [USER] })
        void queryClient?.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
    }, [queryClient])

    // Advisory tasks (future-dated, rails still usable) are about KEEPING
    // access; blocking tasks are about ENABLING it — don't tell a blocked user
    // their transfers are "available". A hosted task carries the rail currency,
    // so name the corridor ("unlock euro bank transfers") instead of the generic
    // "bank transfers" when we know it.
    const corridorLabel = (currency: CorridorCurrency): string => {
        switch (currency) {
            case 'USD':
                return t('pendingTasks.corridors.USD')
            case 'EUR':
                return t('pendingTasks.corridors.EUR')
            case 'GBP':
                return t('pendingTasks.corridors.GBP')
            case 'MXN':
                return t('pendingTasks.corridors.MXN')
        }
    }
    const taskCopy = (task: NextAction): { title: string; description: string } => {
        if (isInformationRequestTask(task)) {
            return { title: tKyc('documentRequest.title'), description: t('pendingTasks.documentDescription') }
        }
        const advisory = !!task.effectiveDate
        if (isCardDocumentTask(task)) {
            switch (cardDocumentTaskKind(task, report?.card?.reason)) {
                case 'proofOfAddress':
                    return {
                        title: t('pendingTasks.cardDocumentTitle'),
                        description: t('pendingTasks.cardAddressDescription'),
                    }
                case 'additionalInfo':
                    return {
                        title: tCard('status.requiresInfoTitle'),
                        description: t('pendingTasks.cardInfoDescription'),
                    }
                case 'tos':
                    return {
                        title: t('pendingTasks.tosTitle'),
                        description: t('pendingTasks.cardTosDescription'),
                    }
                case 'identity':
                    return {
                        title: t('pendingTasks.cardDocumentTitle'),
                        description: t('pendingTasks.cardIdentityDescription'),
                    }
            }
        }
        if (task.kind === 'sumsub') {
            if (isBridgeDocumentTask(task)) {
                if (isSelfieChoice(task))
                    return { title: tKyc('documentRequest.title'), description: tVerification('drawers.stepBody') }
                if (accountStep) return { title: tKyc('documentRequest.title'), description: accountStep.description }
                const reason = taskReason(task)
                const key = reasonCodeKey(reason?.code)
                return {
                    title: tKyc(kycActionTitleKey(reason?.code)),
                    description: key ? tIdentity(key) : reason?.userMessage || tKyc('setup.documentDescription'),
                }
            }
            return { title: t('pendingTasks.documentTitle'), description: t('pendingTasks.documentDescription') }
        }
        if (task.kind === 'accept-tos') {
            if (task.key === 'accept-tos:sepa') {
                return {
                    title: t('pendingTasks.tosSepaTitle'),
                    description: advisory
                        ? t('pendingTasks.tosSepaDescriptionAdvisory')
                        : t('pendingTasks.tosSepaDescription'),
                }
            }
            return {
                title: t('pendingTasks.tosTitle'),
                description: advisory ? t('pendingTasks.tosDescriptionAdvisory') : t('pendingTasks.tosDescription'),
            }
        }
        if (task.currency && CORRIDOR_CURRENCIES.has(task.currency)) {
            const corridor = corridorLabel(task.currency as CorridorCurrency)
            return {
                title: t('pendingTasks.verifyTitleCorridor', { corridor }),
                description: advisory
                    ? t('pendingTasks.verifyDescriptionCorridorAdvisory', { corridor })
                    : t('pendingTasks.verifyDescriptionCorridor', { corridor }),
            }
        }
        return {
            title: t('pendingTasks.verifyTitle'),
            description: advisory ? t('pendingTasks.verifyDescriptionAdvisory') : t('pendingTasks.verifyDescription'),
        }
    }

    // Advisory tasks wait for stored dismissals (see above). Until then neither
    // the card nor `whenEmpty` paints, or the carousel would flash in and out.
    const isHydratingDismissals = dismissible && dismissedKeys === null && tasks.some((task) => isDismissibleTask(task))

    // An open terms step or selfie-or-upload choice outlives a refresh that drops its task from the list.
    if (visibleTasks.length === 0 && !activeTosTask && !choiceTask) {
        return (
            <>
                {!isHydratingDismissals && whenEmpty}
                {!hostedFlows && documentFlow.modals}
            </>
        )
    }

    return (
        <>
            {visibleTasks.length > 0 && (
                <div>
                    <Carousel>
                        {visibleTasks.map((task) => {
                            const copy = taskCopy(task)
                            const isInfoRequest = isInformationRequestTask(task)
                            const isHosted = task.kind === 'bridge-hosted'
                            const isCard = isCardDocumentTask(task)
                            const isCardTos = isCard && cardDocumentTaskKind(task, report?.card?.reason) === 'tos'
                            const isDocument = task.kind === 'sumsub' && !isCard
                            const deadline = formatEffectiveDate(task.effectiveDate, locale)
                            const startError =
                                isDocument && documentFlow.startedTaskKey === task.key ? documentFlow.error : null
                            return (
                                <Card key={task.key} position="solo" className="embla__slide relative p-0">
                                    <div className="flex flex-col items-center gap-2 px-4 py-4 text-center">
                                        {dismissible && isDismissibleTask(task) && (
                                            <button
                                                type="button"
                                                aria-label={t('pendingTasks.dismiss', { task: copy.title })}
                                                onClick={() => handleDismissTask(task)}
                                                className="absolute top-3 right-3 z-10 cursor-pointer p-0 text-black transition-opacity duration-instant after:absolute after:-inset-4 focus-visible:outline-[3px] focus-visible:outline-action-focus active:opacity-60"
                                            >
                                                <Icon name="cancel" size={16} />
                                            </button>
                                        )}
                                        <div className="flex size-10 items-center justify-center rounded-full bg-background-icon-bubble-yellow">
                                            <Icon
                                                name={
                                                    isHosted || isDocument || (isCard && !isCardTos) || isInfoRequest
                                                        ? 'user-id'
                                                        : 'badge'
                                                }
                                                size={20}
                                            />
                                        </div>
                                        <div className="w-full">
                                            <div className="text-body-m-semibold">{copy.title}</div>
                                            <div className="text-body-s text-foreground-secondary">
                                                {copy.description}
                                            </div>
                                            {deadline && (
                                                <div className="mt-1 text-body-xs font-medium">
                                                    {t('pendingTasks.completeBefore', { deadline })}
                                                </div>
                                            )}
                                        </div>
                                        <Button
                                            variant="primary"
                                            shadowSize="4"
                                            className="mt-1 w-full"
                                            loading={isDocument && documentFlow.isLoading}
                                            disabled={isDocument && documentFlow.isLoading}
                                            onClick={() => handleOpenTask(task)}
                                        >
                                            {isInfoRequest
                                                ? tVerification('drawers.stepCta')
                                                : isCard
                                                  ? t('pendingTasks.cardDocumentCta')
                                                  : isSelfieChoice(task)
                                                    ? tVerification('drawers.stepCta')
                                                    : isDocument
                                                      ? isBridgeDocumentTask(task)
                                                          ? accountStep
                                                              ? accountStep.cta
                                                              : tKyc(
                                                                    kycActionCtaKey(
                                                                        { ...task, key: bridgeDocumentActionKey(task) },
                                                                        taskReason(task)?.code
                                                                    )
                                                                )
                                                          : t('pendingTasks.documentCta')
                                                      : isHosted
                                                        ? tKyc('continueVerification')
                                                        : tKyc('setup.reviewTerms')}
                                        </Button>
                                        {accountStep && isBridgeDocumentTask(task) && !isSelfieChoice(task) && (
                                            <LinkButton href={accountStep.detailsHref}>
                                                {accountStep.detailsLabel}
                                            </LinkButton>
                                        )}
                                        {startError && (
                                            <Callout
                                                priority="error"
                                                className="w-full text-left"
                                                data-testid="document-task-start-error"
                                            >
                                                {startError}
                                            </Callout>
                                        )}
                                    </div>
                                </Card>
                            )
                        })}
                    </Carousel>
                </div>
            )}

            {visibleTasks.length === 0 && !isHydratingDismissals && whenEmpty}

            {!hostedFlows && documentFlow.modals}

            {!hostedFlows && activeTosTask && (
                <BridgeTosStep
                    visible
                    country={bridgeTosCountryForAction(activeTosTask)}
                    actionKey={activeTosTask.key}
                    onAccepted={handleTosAccepted}
                    onComplete={closeTos}
                    onSkip={closeTos}
                />
            )}

            <BridgeSelfieChoiceDrawer
                open={!!choiceTask}
                onOpenChange={(open) => {
                    if (!open) setChoiceTask(null)
                }}
                uploading={documentFlow.isLoading}
                onTakeSelfie={() => {
                    setChoiceTask(null)
                    router.push(ADDITIONAL_VERIFICATION_ROUTE)
                }}
                onUpload={() => {
                    if (!choiceTask) return
                    setChoiceTask(null)
                    documentFlow.start(choiceTask, taskReason(choiceTask)?.code)
                }}
            />
        </>
    )
}
