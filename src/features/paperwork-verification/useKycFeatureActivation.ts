'use client'

import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/authContext'
import {
    activateKycFeature,
    type KycActivationFeature,
    type KycFeatureActivationResult,
} from '@/app/actions/kyc-feature-activation'
import {
    entryAction,
    isBankWaitlist,
    reportEntry,
    supportRefusal,
    type ReportScope,
} from '@/features/kyc-features/report'
import type { FeatureReportEntry } from '@/types/capabilities'
import { paperworkVerificationFeaturePath } from './paperworkVerificationEntry'
import { markVerifySource } from './verifySource'
import { findKycDocumentPlan } from '@/app/actions/kyc-workflow'
import { bankTermsToAccept } from '@/utils/bridge-terms.utils'
import type { FeatureReverificationEntry } from '@/app/actions/types/kyc-reverification.types'
import { currentReverificationDestination, featureReverificationPath } from '@/utils/kyc-reverification'
import { RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import { readInformationRequests, withInformationRequests } from '@/services/information-requests'
import { gateFromEntry, gateRemedy } from '@/utils/capability-gate'

export const KYC_ACTIVATION_POLL_MS = 15_000
// Manteca often opens a peso account seconds after the request (TASK-25059 replays: 4 s and 17 s after the
// user had left), so the user waits on screen and is read again fast until it opens.
export const KYC_ACTIVATION_SETTLE_POLL_MS = 5_000
export const KYC_ACTIVATION_SETTLE_MS = 120_000

function canContinue(feature: KycActivationFeature, result: KycFeatureActivationResult | null): boolean {
    if (result?.kind !== 'report') return false
    return (
        result.report.state === 'on' ||
        result.report.state === 'ready' ||
        (feature === 'card' && result.report.state === 'action_required' && !result.report.action)
    )
}

export function useKycFeatureActivation(
    feature: KycActivationFeature,
    {
        scope: reportScope,
        enabled = true,
        automatic = false,
        startOnArrival = false,
        selectedCurrency,
    }: {
        /**
         * Activate on arrival instead of asking for the tap: the user already asked for this account
         * by picking it (ARS Add money, TASK-25059). A waiting answer holds the user on a progress
         * screen and reads them fast for a while. A conflict does not redirect; it stays in `result`
         * and the screen asks for the tap, whose redirect then works as before.
         */
        startOnArrival?: boolean
        /**
         * Activate on mount, with no tap: a provider whose use needs no consent of the user's (Avenia,
         * Aleks 2026-11-14). A missing answer or an identity not approved then stays in `result` for
         * the caller to show in place, because a redirect would send Back straight into it again.
         */
        automatic?: boolean
        scope?: ReportScope
        enabled?: boolean
        selectedCurrency?: string
    } = {}
) {
    const { user, fetchUser } = useAuth()
    const fetchUserRef = useRef(fetchUser)
    fetchUserRef.current = fetchUser
    const router = useRouter()
    const routerRef = useRef(router)
    routerRef.current = router
    const userId = user?.user?.userId
    // The bank account opens with Bridge's terms accepted on the set-up screen (TASK-25694): its tap is the
    // acceptance, so a start on arrival waits for it.
    const bridgeTerms =
        feature === 'bank' ? bankTermsToAccept(user?.capabilities?.features?.bank?.state, user?.residence) : null
    const startsOnArrival = startOnArrival && !bridgeTerms
    const oneShot = user?.identityVerification?.oneShot === true
    const identityStatus = user?.identityVerification?.status
    const rawFeatures = user?.capabilities?.features
    const informationRequests = readInformationRequests(user?.capabilities)
    const features =
        informationRequests.length && rawFeatures
            ? withInformationRequests(rawFeatures, informationRequests)
            : rawFeatures
    const capabilityRails = user?.capabilities?.rails ?? []
    const capabilityActions = user?.capabilities?.nextActions ?? []
    const isInformationRequestEntry = (entry: FeatureReportEntry | undefined) =>
        !!entry &&
        gateRemedy(gateFromEntry(entry, { rails: capabilityRails, nextActions: capabilityActions })) ===
            'information-request'
    // The report has no `pix` entry, and a resident abroad may hold Manteca's BRL account: only the
    // activation itself says whether their Avenia account is open.
    const existing = features
        ? reportScope
            ? reportEntry(features, 'deposit', reportScope, user?.capabilities?.rails)
            : feature === 'pix'
              ? undefined
              : features[feature]
        : undefined
    const selected =
        selectedCurrency && (feature === 'bank' || feature === 'local')
            ? features?.[feature].accounts[selectedCurrency]
            : undefined
    const selectedAction = selected && entryAction(selected, capabilityActions)
    const selectedActionKind = selectedAction?.kind
    // Keep the deposit screens' existing scoped actions and local-account refusal UI. Both deposit
    // flows ask for a missing email (TASK-25345).
    const handledByDepositFlow =
        selectedActionKind === 'restart-identity' ||
        (feature === 'bank' && isInformationRequestEntry(selected)) ||
        (feature === 'local' && selected?.state === 'refused') ||
        (selected?.state === 'action_required' &&
            (selectedActionKind === 'sumsub' ||
                selectedActionKind === 'provide-email' ||
                (feature === 'bank' &&
                    (selectedActionKind === 'bridge-hosted' ||
                        selectedActionKind === 'questions' ||
                        selectedActionKind === 'accept-tos'))))
    const selectedWaiting =
        selected?.state === 'pending' || selected?.state === 'setting_up' || selectedActionKind === 'wait'
    // Bank accounts a provider refused for good (a Bridge duplicate, TASK-24968), or the Bridge waitlist
    // (TASK-25921): the report already says why. A new activation would only answer the same, and Bridge's
    // terms must not be asked first.
    const bankSupportRefusal =
        feature === 'bank' && !selectedCurrency && !isInformationRequestEntry(existing)
            ? (supportRefusal(existing, capabilityActions) ??
              (existing?.state === 'refused' && isBankWaitlist(existing.reason) ? existing : undefined))
            : undefined
    const selectedStatus: FeatureReportEntry | undefined =
        !handledByDepositFlow && selected
            ? selectedWaiting
                ? { ...selected, state: 'setting_up' }
                : selected.state === 'refused' || selectedActionKind === 'contact-support'
                  ? { ...selected, state: 'refused' }
                  : undefined
            : bankSupportRefusal
    const alreadyOn = selectedCurrency
        ? selected?.state === 'on' || handledByDepositFlow
        : existing?.state === 'on' || (feature === 'bank' && !!reportScope && isInformationRequestEntry(existing))
    const ars =
        !selectedCurrency &&
        feature === 'local' &&
        reportScope?.channel === 'bank' &&
        identityStatus === 'verified' &&
        (reportScope.country === 'AR' || reportScope.method === 'BANK_TRANSFER_AR')
            ? features?.local.accounts.ARS
            : undefined
    const arsProvisioning = ars?.state === 'pending' || ars?.state === 'setting_up'
    const consentKey = JSON.stringify([
        userId,
        oneShot,
        feature,
        reportScope?.channel,
        reportScope?.country,
        reportScope?.method,
        reportScope?.railId,
        selectedCurrency,
    ])
    const recovery = useRef({ key: consentKey, waiting: false })
    if (recovery.current.key !== consentKey) recovery.current = { key: consentKey, waiting: false }
    const scopeKey = JSON.stringify([
        consentKey,
        identityStatus,
        enabled,
        arsProvisioning,
        selected?.state,
        selected?.reason,
        selectedActionKind,
        selected?.action,
    ])
    const generation = useRef({ key: scopeKey, value: 0 })
    if (generation.current.key !== scopeKey) generation.current = { key: scopeKey, value: generation.current.value + 1 }
    const scope = `${scopeKey}:${generation.current.value}`
    const currentScope = useRef(scope)
    currentScope.current = scope
    const mounted = useRef(true)
    const inFlight = useRef<{ scope: string; token: object; promise: Promise<boolean> } | null>(null)
    const reportedState = useRef<string | null>(null)
    const [saved, setSaved] = useState<{ scope: string; result: KycFeatureActivationResult } | null>(null)
    const [planEntry, setPlanEntry] = useState<{ scope: string; entry: FeatureReverificationEntry } | null>(null)
    const [loadingScope, setLoadingScope] = useState<string | null>(null)
    // only where the caller knows the account opens in seconds; the wait reads the user, so it needs the currency
    // Bridge does not open an account in seconds: a bank start on arrival has no progress wait
    const settles = startsOnArrival && !!selectedCurrency && feature !== 'bank'
    const [settleSpent, setSettleSpent] = useState(false)
    const result: KycFeatureActivationResult | null = arsProvisioning
        ? { kind: 'report', report: { state: ars.state } }
        : saved?.scope === scope
          ? saved.result
          : null
    // An automatic activation serves an identity of the older flow too: the API opens its account the same way.
    const gated = oneShot || automatic
    const hasSelectedStatus = !!selectedStatus
    // The address step already owns the screen until Sumsub approves a residence; probing
    // /users/kyc/plan?feature=... before then cannot offer a feature re-verification (TASK-25749).
    const residenceAddressPending =
        existing?.action === RESIDENCE_ADDRESS_ACTION_KEY ||
        existing?.reason === 'residence_unresolved' ||
        existing?.reason === 'residence_address_in_review'
    const reverification =
        alreadyOn || !enabled
            ? null
            : result?.kind === 'conflict' && result.code === 'feature_reverification_required'
              ? result.entry
              : planEntry?.scope === scope
                ? planEntry.entry
                : null
    const allowed =
        !!userId && !reverification && !hasSelectedStatus && (!gated || alreadyOn || canContinue(feature, result))

    useEffect(() => {
        if (
            !enabled ||
            !userId ||
            oneShot ||
            automatic ||
            alreadyOn ||
            hasSelectedStatus ||
            arsProvisioning ||
            residenceAddressPending ||
            identityStatus !== 'verified' ||
            feature === 'qr' ||
            feature === 'pix'
        )
            return
        const controller = new AbortController()
        void findKycDocumentPlan('entry', controller.signal, feature)
            .then((plan) => {
                if (!controller.signal.aborted && currentScope.current === scope && plan?.entry)
                    setPlanEntry({ scope, entry: plan.entry })
            })
            .catch(() => {})
        return () => controller.abort()
    }, [
        enabled,
        userId,
        oneShot,
        automatic,
        alreadyOn,
        hasSelectedStatus,
        arsProvisioning,
        residenceAddressPending,
        identityStatus,
        feature,
        scope,
    ])

    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
            inFlight.current = null
        }
    }, [])

    // beforeRedirect runs before a redirect to /verify, so a caller's own URL write cannot supersede it.
    // A start on arrival never redirects: Back from the page it would open lands on this screen, which
    // would start and redirect again. Its answer stays in `result`, and the screen asks for the tap.
    const activate = useCallback(
        (options?: { beforeRedirect?: () => Promise<void>; onArrival?: boolean }): Promise<boolean> => {
            const redirects = !automatic && !options?.onArrival
            if (!mounted.current || currentScope.current !== scope || !userId || !enabled) return Promise.resolve(false)
            if (arsProvisioning || hasSelectedStatus) return Promise.resolve(false)
            const returnTo = currentReverificationDestination()
            if (reverification) {
                if (redirects)
                    return Promise.resolve(options?.beforeRedirect?.()).then(() => {
                        if (mounted.current && currentScope.current === scope)
                            routerRef.current.push(featureReverificationPath(reverification, returnTo))
                        return false
                    })
                return Promise.resolve(false)
            }
            if (!gated || alreadyOn) return Promise.resolve(true)
            if (inFlight.current?.scope === scope) return inFlight.current.promise
            setLoadingScope(scope)
            const token = {}
            const promise = (async () => {
                let next: KycFeatureActivationResult
                try {
                    next = await activateKycFeature(feature)
                } catch (error) {
                    Sentry.captureException(error, {
                        tags: { ...criticalFlowTags('kyc'), kyc_step: 'feature_activation' },
                    })
                    next = { kind: 'failed' }
                }
                if (!mounted.current || currentScope.current !== scope || inFlight.current?.token !== token)
                    return false
                if (canContinue(feature, next) && fetchUserRef.current) {
                    try {
                        await fetchUserRef.current({ throwOnError: true })
                    } catch (error) {
                        Sentry.captureException(error, {
                            tags: { ...criticalFlowTags('kyc'), kyc_step: 'activation_refresh' },
                        })
                        next = { kind: 'failed' }
                    }
                    if (!mounted.current || currentScope.current !== scope || inFlight.current?.token !== token)
                        return false
                } else if (
                    next.kind === 'report' &&
                    !options?.onArrival &&
                    next.report.state !== reportedState.current
                ) {
                    // a tap from a row: the row reads its new state ("Getting ready") from the user, once per change
                    void Promise.resolve(fetchUserRef.current?.()).catch(() => {})
                }
                if (next.kind === 'report') reportedState.current = next.report.state
                setSaved({ scope, result: next })
                if (next.kind === 'conflict' && next.code === 'feature_reverification_required') {
                    recovery.current.waiting = false
                    if (redirects) {
                        await options?.beforeRedirect?.()
                        if (mounted.current && currentScope.current === scope)
                            routerRef.current.push(featureReverificationPath(next.entry, returnTo))
                    }
                    return false
                }
                if (next.kind === 'conflict' && next.code === 'identity_not_approved') {
                    // /verify is the identity's status screen; a failed check is decided, so nothing waits on it.
                    recovery.current.waiting = identityStatus !== 'failed'
                    if (redirects) {
                        await options?.beforeRedirect?.()
                        if (mounted.current && currentScope.current === scope) {
                            markVerifySource('unlock_payments')
                            routerRef.current.push('/verify')
                        }
                    }
                } else {
                    recovery.current.waiting = false
                }
                if (
                    next.kind === 'conflict' &&
                    next.code === 'questions_missing' &&
                    feature !== 'qr' &&
                    feature !== 'pix' &&
                    redirects
                ) {
                    await options?.beforeRedirect?.()
                    if (mounted.current && currentScope.current === scope)
                        routerRef.current.push(paperworkVerificationFeaturePath(feature))
                }
                return canContinue(feature, next)
            })().finally(() => {
                if (inFlight.current?.promise === promise) {
                    inFlight.current = null
                    if (mounted.current && currentScope.current === scope) setLoadingScope(null)
                }
            })
            inFlight.current = { scope, token, promise }
            return promise
        },
        [
            scope,
            userId,
            gated,
            feature,
            alreadyOn,
            arsProvisioning,
            hasSelectedStatus,
            enabled,
            identityStatus,
            automatic,
            reverification,
        ]
    )

    // A start on arrival waits for the screen the tap would have come from: nothing answered yet.
    const startsNow = automatic || (startsOnArrival && !allowed && !result && !hasSelectedStatus && !reverification)
    // once per scope: a failure or a missing answer stays on screen until the user acts
    const autoStarted = useRef<string | null>(null)
    useEffect(() => {
        if (!startsNow || !enabled || !userId || autoStarted.current === scope) return
        autoStarted.current = scope
        void activate({ onArrival: true })
    }, [startsNow, enabled, userId, scope, activate])

    useEffect(() => {
        if (enabled && identityStatus === 'verified' && recovery.current.waiting) {
            recovery.current.waiting = false
            void activate()
        }
    }, [enabled, identityStatus, activate])

    const waiting = selectedStatus
        ? selectedStatus.state === 'setting_up'
        : result?.kind === 'report' && (result.report.state === 'setting_up' || result.report.state === 'pending')
    // One wait per visit, whether this visit asked for the account or found it already being set up: a user
    // who left the first wait and came back sees the progress again, not the exit (TASK-25059).
    const settleWindow = settles && waiting && !settleSpent
    useEffect(() => {
        if (!settleWindow) return
        const timer = setTimeout(() => setSettleSpent(true), KYC_ACTIVATION_SETTLE_MS)
        return () => clearTimeout(timer)
    }, [settleWindow])
    // The automatic activation says the account is open, yet its caller still shows: the route it
    // reads lags behind, so the user is read again until it catches up.
    const openedAhead = automatic && canContinue(feature, result)
    const refreshing = useRef(false)
    useEffect(() => {
        if ((!waiting && !openedAhead) || alreadyOn || arsProvisioning || !enabled) return
        const poll = async () => {
            if (!selectedCurrency && !openedAhead) {
                void activate()
                return
            }
            if (refreshing.current || currentScope.current !== scope) return
            refreshing.current = true
            try {
                await fetchUserRef.current?.()
            } catch {
                // Keep the last known setup status until the next profile read.
            } finally {
                refreshing.current = false
            }
        }
        const timer = setInterval(poll, settleWindow ? KYC_ACTIVATION_SETTLE_POLL_MS : KYC_ACTIVATION_POLL_MS)
        window.addEventListener('focus', poll)
        return () => {
            clearInterval(timer)
            window.removeEventListener('focus', poll)
        }
    }, [waiting, openedAhead, alreadyOn, arsProvisioning, enabled, activate, selectedCurrency, scope, settleWindow])

    const isLoading = loadingScope === scope
    return {
        allowed,
        userReady: !!userId,
        result,
        reverification,
        selectedStatus,
        arsProvisioning,
        isLoading,
        /** The account was just asked for and usually opens in seconds: the user waits on screen. */
        // startsNow covers the first frame, before the start's effect has set isLoading
        settling: settleWindow || (settles && (startsNow || (isLoading && !result))),
        activate,
        /** Bridge's documents while the bank set-up owes their acceptance (`BankSetupDrawer`). */
        bridgeTerms,
    }
}
