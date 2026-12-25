'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useQueryState } from 'nuqs'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { NameChip } from '@/components/Setup/redesign/shell/NameChip'
import { SetupScreen } from '@/components/Setup/redesign/shell/SetupScreen'
import { SetupShell } from '@/components/Setup/redesign/shell/SetupShell'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useAuth } from '@/context/authContext'
import { DEPOSIT_RAIL_ORDER, DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import { useAccountStep } from '@/features/home/useAccountStep'
import { isProviderVerified } from '@/features/kyc-features/providerVerified'
import { entryAction, isBankPostalCodeStep } from '@/features/kyc-features/report'
import { trackKycControl, type PaperworkVerificationTrackingContext } from '@/features/paperwork-verification/analytics'
import { verifiedFollowUps, type FollowUpLabel } from '@/features/paperwork-verification/followUps'
import { restoreNativeStatusBar } from '@/features/paperwork-verification/useInsetColor'
import { currentVerifySource } from '@/features/paperwork-verification/verifySource'
import { applyBridgeTosAccepted, useAcceptedBridgeTosKeys } from '@/hooks/useBridgeTosAccepted'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useReturnTo } from '@/hooks/useSafeBack'
import { markSubmitted } from '@/hooks/useSubmissionWindow'
import { hasPreparingCapability } from '@/hooks/useUserAutoRefresh'
import { getLockState } from '@/utils/app-lock-state'
import Loading from '@/components/Global/Loading'
import { trackAddMoney } from '../analytics'
import { displayedAddMoneyMethods } from '../addMoneyMethods'
import { AddMoneyMethodList, type StepSubject } from '../AddMoneyMethodList'
import { useAddMoneyReadiness } from '../useAddMoneyReadiness'
import { useWorkingAddMoneyRoute } from '../useWorkingAddMoneyRoute'
import { markBankReadyShown, readyAccountIds, rowAccountIds, shownBankReady, takeReshowing } from './bankReadyReminder'
import { VerifiedArt } from './VerifiedArt'
import {
    rowReturn,
    rowStates,
    rowsSettled,
    returningFromRow,
    VERIFIED_ROWS_SETTLE_MS,
    type VerifiedPageVariant,
    identityJustApproved,
    VISIT_PARAM,
    verifiedEventStates,
    verifiedPageAccess,
} from './verifiedRows'

/** the ID check's screen id and context, which the funnels read for the controls of the page after it */
const ID_CONFIRMED = 'id-confirmed'
const CONTROL_CONTEXT: PaperworkVerificationTrackingContext = { flow: 'paperwork_verification', residence: null }

/**
 * A bank document or the bank's own check makes the bank row read "Action needed", and the row opens the step
 * (spec 9.4 default), so it is not a row of its own here. The card's steps stay above the rows, and so do the
 * bank's terms while the bank row does not ask for them (another bank account works).
 */
const ON_THE_BANK_ROW: ReadonlySet<FollowUpLabel> = new Set(['bankDocument', 'bankCheck'])

/**
 * "ID verified" (add-money proposal, rules 1-3; TASK-25133 spec 6.4): where every first-time ID check ends once
 * approved, no modal. The pink stage of the sign-up Celebration, then the Add money rows, whose words come from
 * `statusWord`; an "Action needed" row starts its step. A check opened from a task with a `returnTo` (the card's
 * funding step) goes back there from its rows and from "Not now"; without one, the steps a feature still asks
 * for sit above the rows. `bank-ready` is the same page, re-shown once a bank account opens (slice 5).
 */
export function VerifiedPage({ variant, returnTo }: { variant: VerifiedPageVariant; returnTo: string | null }) {
    // the shell paints the native status bar pink; a layout cleanup runs before the next screen paints its own
    useLayoutEffect(() => restoreNativeStatusBar, [])
    const t = useTranslations('addMoney.verified')
    const tRoot = useTranslations()
    const locale = useLocale()
    const router = useRouter()
    const [visitToken, setVisitToken] = useQueryState(VISIT_PARAM)
    const { user, fetchUser } = useAuth()
    const { capabilities } = useCapabilities()
    const userId = user?.user.userId
    const acceptedTosKeys = useAcceptedBridgeTosKeys(userId)
    const readiness = useAddMoneyReadiness(true, true, undefined, true)
    const workingRoute = useWorkingAddMoneyRoute()
    const accountStep = useAccountStep(true)
    const backToTask = useReturnTo(returnTo ?? '/home')

    // the accounts open just after approval: the submission window polls them, and after the wait the rows count
    // as resolved whatever they say
    const [settled, setSettled] = useState(false)
    const openedAt = useRef(Date.now())
    const entry = useRef(currentVerifySource() ?? 'direct')
    useEffect(() => {
        markSubmitted()
        const timer = setTimeout(() => setSettled(true), VERIFIED_ROWS_SETTLE_MS)
        return () => clearTimeout(timer)
    }, [])

    const report = applyBridgeTosAccepted(capabilities.features, capabilities.nextActions, acceptedTosKeys)
    const methods = readiness.pickerMethods
    const visibleMethods = displayedAddMoneyMethods({
        pickerMethods: methods,
        arsRefused: readiness.arsRefused,
        pixRefused: readiness.pixRefused,
        pixPaused: readiness.pixPaused,
    })
    // the open accounts this page has a row for: named in "Your USD and EUR accounts are open", recorded as shown
    const rowReady = readiness.isLoading ? [] : rowAccountIds(readyAccountIds(report), methods)
    const readyCurrencies = rowReady.map((id) => id.split('.')[1])
    const rows = rowStates(visibleMethods, readiness.rows)
    const resolved = !readiness.isLoading && (settled || rowsSettled(rows))
    const stateProps = verifiedEventStates(rows, settled)
    // the bank accounts that ask for a step, in catalogue order: the bank row starts the first one's. A postal
    // code refusal is a step too: the row reads "Action needed" for it (statusWord)
    const waitingBank = DEPOSIT_RAIL_ORDER.map((corridor) => DEPOSIT_RAILS[corridor])
        .filter((rail) => {
            const entry = report?.bank.accounts[rail.currency]
            return (
                rail.provider === 'bridge' &&
                (entry?.state === 'action_required' ||
                    isBankPostalCodeStep(entry) ||
                    entry?.informationRequest?.state === 'open')
            )
        })
        .map((rail) => rail.currency)
    const bankStepCurrency = waitingBank[0] ?? 'USD'
    const termsCurrency = waitingBank.find((currency) => {
        const entry = report?.bank.accounts[currency]
        return !!entry && entryAction(entry, capabilities.nextActions)?.kind === 'accept-tos'
    })
    // the bank row that reads "Action needed" and starts the terms itself: the page asks for them once. A row
    // whose first step is another account's (a document) leaves the terms row in place (Chip on #4364).
    const bankRowStartsTerms =
        readiness.rows.bank.kind === 'status' &&
        readiness.rows.bank.word === 'action_needed' &&
        (termsCurrency === undefined || termsCurrency === bankStepCurrency)
    const followUps =
        variant === 'verified' && !returnTo
            ? verifiedFollowUps(capabilities.nextActions, report).filter(
                  (followUp) =>
                      !ON_THE_BANK_ROW.has(followUp.label) && !(followUp.label === 'bankTerms' && bankRowStartsTerms)
              )
            : []
    const control = (name: string, value?: string) => {
        if (variant === 'verified')
            trackKycControl({ ctx: CONTROL_CONTEXT, screenId: ID_CONFIRMED }, name, 'tap', value)
    }

    // a direct visit must not claim a verification it does not have (Chip on #4317), nor count as a view
    const justApproved = useRef(identityJustApproved()).current
    const access = verifiedPageAccess(user ? user.identityVerification?.status : undefined, settled, justApproved)
    // the visit Home's reminder opened takes its accounts on mount (before the shown effect below runs), so a
    // visit left before it shows ends the hand-off; in an effect, not render, so a discarded render takes nothing
    const reshown = useRef<string[] | null>(null)
    useEffect(() => {
        reshown.current = takeReshowing()
    }, [])
    // a return from a row's flow is the same visit: no second shown or resolved event
    const sameVisit = useRef<boolean | null>(null)
    if (sameVisit.current === null) sameVisit.current = returningFromRow(visitToken)
    // a row's way back: the page's own history entry carries the token too, because Back returns to it
    const [back, setBack] = useState<{ token: string; path: string } | null>(null)
    useEffect(() => {
        if (!returnTo) setBack(rowReturn(variant))
    }, [returnTo, variant])
    const shown = useRef(sameVisit.current)
    useEffect(() => {
        if (shown.current || readiness.isLoading || access !== 'show') return
        shown.current = true
        trackAddMoney(ANALYTICS_EVENTS.VERIFIED_PAGE_SHOWN, { entry: entry.current, variant, ...stateProps })
        // Home's reminder opened it: the re-show counts only now that the page shows
        if (reshown.current)
            trackAddMoney(ANALYTICS_EVENTS.VERIFIED_PAGE_RESHOWN, { accounts: reshown.current, variant })
        // once per view, with the rows as they first read
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [readiness.isLoading, access])
    const reportedResolve = useRef(sameVisit.current)
    useEffect(() => {
        if (!resolved || access !== 'show' || reportedResolve.current) return
        reportedResolve.current = true
        trackAddMoney(ANALYTICS_EVENTS.VERIFIED_PAGE_ROWS_RESOLVED, {
            entry: entry.current,
            variant,
            wait_ms: Date.now() - openedAt.current,
            ...stateProps,
        })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [resolved, access])

    // the step opens for its account: on the bank row, the first bank account that asks for it
    const startStep = (subject: StepSubject) => accountStep.start(subject !== 'bank' ? subject : bankStepCurrency)

    // Keep refreshing while an account on this screen is still setting up (capped at 4 min) whenever the
    // app-wide `useUserAutoRefresh` isn't already polling (e.g. client-only accepted Bridge terms before the
    // backend moves the rail out of `action_required`), and catch up immediately on tab visibility or focus.
    const waitingOnAccount =
        acceptedTosKeys.size > 0 ||
        rows.bank === 'getting_ready' ||
        rows.ars === 'getting_ready' ||
        rows.pix === 'getting_ready'
    const needsLocalPoll = waitingOnAccount && !hasPreparingCapability(user)
    const userRefreshInFlight = useRef(false)
    useEffect(() => {
        if (access !== 'show' || !needsLocalPoll || typeof fetchUser !== 'function') return
        let cancelled = false
        let ticks = 0
        const POLL_MS = 3_000
        const MAX_TICKS = 80
        let timer: ReturnType<typeof setInterval> | null = null

        const triggerRefresh = (skipWhenHidden: boolean) => {
            if (cancelled || getLockState() === 'locked' || userRefreshInFlight.current) return
            if (skipWhenHidden && typeof document !== 'undefined' && document.hidden) return
            if (ticks >= MAX_TICKS) {
                if (timer) clearInterval(timer)
                return
            }
            ticks += 1
            userRefreshInFlight.current = true
            void Promise.resolve(fetchUser())
                .catch(() => {})
                .finally(() => {
                    userRefreshInFlight.current = false
                })
        }

        timer = setInterval(() => triggerRefresh(true), POLL_MS)
        const handleFocus = () => triggerRefresh(true)
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') triggerRefresh(false)
        }
        if (typeof window !== 'undefined') window.addEventListener('focus', handleFocus)
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', handleVisibilityChange)

        return () => {
            cancelled = true
            if (timer) clearInterval(timer)
            if (typeof window !== 'undefined') window.removeEventListener('focus', handleFocus)
            if (typeof document !== 'undefined')
                document.removeEventListener('visibilitychange', handleVisibilityChange)
        }
    }, [access, needsLocalPoll, fetchUser])

    useEffect(() => {
        if (access === 'leave') router.replace('/home')
    }, [access, router])
    // an account seen ready here, or from the bank_ready push, never opens the reminder again;
    // also seed [] immediately when nothing is ready yet so an early "Not now" tap before deposit-accounts
    // finishes loading still records that the user saw /verified with 0 ready accounts.
    const reportReadyCount = readyAccountIds(report).length
    useEffect(() => {
        if (!userId || access !== 'show') return
        if (!readiness.isLoading) {
            markBankReadyShown(userId, rowReady)
        } else if (report && reportReadyCount === 0 && !shownBankReady(userId)) {
            markBankReadyShown(userId, [])
        }
        // rowReady by value: a new array on every render
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId, access, readiness.isLoading, report, reportReadyCount, rowReady.join()])
    if (access !== 'show') return <Loading />
    const bankReady = variant === 'bank-ready' && readyCurrencies.length > 0
    const username = user?.user.username
    const accounts = new Intl.ListFormat(locale, { type: 'conjunction' }).format(readyCurrencies)
    const rowsReturnTo = returnTo ?? back?.path

    return (
        <>
            <SetupShell screenId="success">
                <SetupScreen
                    ground="pink"
                    stage="std"
                    chrome={{ back: false, dots: false, lang: false }}
                    art={<VerifiedArt />}
                    footer={null}
                    state={`verified-${variant}`}
                    testId="verified-page"
                    stageCopy={
                        <div className="absolute inset-x-[var(--sr-gutter)] bottom-[calc(100%-var(--sr-stage-std)+1.5rem)] signup-sm:bottom-[calc(100%-var(--sr-stage-std)+1rem)]">
                            <h1 className="text-heading-m text-balance signup-sm:text-heading-s">
                                {bankReady ? t('titleBankReady', { count: readyCurrencies.length }) : t('title')}
                            </h1>
                            {username && (
                                <NameChip username={username} verified={isProviderVerified(report)} className="mt-3" />
                            )}
                            <p className="mt-3 text-body-m text-foreground-primary signup-sm:mt-2 signup-sm:text-body-s">
                                {/* one key with a bank-ready branch: the screen's word budget counts its longest branch */}
                                {t('sub', {
                                    variant: bankReady ? 'bankReady' : 'other',
                                    count: readyCurrencies.length,
                                    accounts,
                                })}
                            </p>
                        </div>
                    }
                >
                    <div className="flex flex-col gap-4">
                        {followUps.length > 0 && (
                            <ListGroup>
                                {followUps.map((followUp) => (
                                    <ListItem
                                        key={followUp.label}
                                        title={tRoot(`kyc.paperworkVerification.steps.followUp.${followUp.label}`)}
                                        body={tRoot(followUp.note)}
                                        bodyWrap
                                        chevron
                                        data-testid={`verify-follow-up-${followUp.label}`}
                                        onClick={() => {
                                            control('follow_up', followUp.label)
                                            if (followUp.href) router.push(followUp.href)
                                            // the terms open on the account that asks for them
                                            else if (followUp.label === 'bankTerms')
                                                accountStep.start(termsCurrency ?? bankStepCurrency)
                                            else startStep('bank')
                                        }}
                                    />
                                ))}
                            </ListGroup>
                        )}
                        {/* the rows wait for the way back, so a row tapped at once still returns to this visit */}
                        {rowsReturnTo && (
                            <AddMoneyMethodList
                                returnTo={rowsReturnTo}
                                identityVerified
                                testIdPrefix="verified-method"
                                workingRoute={workingRoute?.kind}
                                onSelect={(method) => {
                                    control('add_money', method)
                                    trackAddMoney(ANALYTICS_EVENTS.VERIFIED_PAGE_METHOD_TAPPED, {
                                        method,
                                        state: method === 'crypto' ? 'ready' : stateProps[method],
                                        entry: entry.current,
                                        variant,
                                    })
                                }}
                                // Back returns to this history entry, not to the return path: tag it only when leaving the page
                                onNavigate={back ? () => setVisitToken(back.token) : undefined}
                                onStep={startStep}
                            />
                        )}
                    </div>
                    <div className="mt-6 flex justify-center pb-6">
                        <LinkButton
                            onClick={() => {
                                control('later')
                                trackAddMoney(ANALYTICS_EVENTS.VERIFIED_PAGE_LATER, {
                                    entry: entry.current,
                                    variant,
                                    ...stateProps,
                                })
                                if (returnTo) backToTask()
                                else router.replace('/home')
                            }}
                            data-testid="verified-later"
                        >
                            {tRoot('setupRedesign.common.notNow')}
                        </LinkButton>
                    </div>
                </SetupScreen>
            </SetupShell>
            {accountStep.modals}
        </>
    )
}
