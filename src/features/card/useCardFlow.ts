'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import posthog from 'posthog-js'
import { formatUnits } from 'viem'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { USER } from '@/constants/query.consts'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { PUSH_PROMPT_TRIGGERS } from '@/constants/push-prompt.consts'
import { cardApi, type CardInfoResponse } from '@/services/card'
import { useAuth } from '@/context/authContext'
import { RAIN_CARD_OVERVIEW_QUERY_KEY, useRainCardOverview } from '@/hooks/useRainCardOverview'
import { computeCardState, type CardTopLevelState } from '@/components/Card/cardState.utils'
import { servedCardState } from '@/components/Card/servedCardState'
import { pollUntilApplyAdvances, pollUntilReady } from '@/components/Card/cardApply.utils'
import { initiateSelfHealResubmission, startKycAction } from '@/app/actions/sumsub'
import { rainApi, type ApplyForCardResponse, type CardHoldReason, type RainFundingAccess } from '@/services/rain'
import { useRainFunding } from '@/hooks/wallet/useRainFunding'
import { useGrantSessionKey } from '@/hooks/wallet/useGrantSessionKey'
import { fundingAccessQueryKey, useCardFundingAccess } from '@/hooks/useCardFundingAccess'
import { fundingSetupPath, isCollateralReady, sameIdentity, type RainFundingConsent } from '@/utils/rain-funding.utils'
import { useCapabilities } from '@/hooks/useCapabilities'
import { CARD_CLOSED_REASON, refusalOf } from '@/features/kyc-features/report'
import { useHostedVerification } from '@/hooks/useHostedVerification'
import { rainHostedRemediationKind } from '@/utils/bridge-tasks.utils'
import { approvedResidenceCountry } from '@/utils/residence-profile'
import { useModalsContext } from '@/context/ModalsContext'
import { offerPushPrompt } from '@/hooks/useNotifications'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useWallet } from '@/hooks/wallet/useWallet'
import { useZeroDev } from '@/hooks/useZeroDev'
import { writeStoredValue } from '@/utils/safe-storage'
import { isRainBalanceKnown } from '@/utils/balance.utils'
import { useSumsubReloadResume } from '@/hooks/useSumsubReloadResume'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import { useKycFeatureActivation } from '@/features/paperwork-verification/useKycFeatureActivation'
import { RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import { residenceAddressEntry } from '@/features/kyc-features/residenceAddressEntry'
import { API_ERROR_CODES, ApiError, wireErrorCode } from '@/services/api-error'
import {
    identityStartRefusalPath,
    paperworkVerificationEntryRoute,
} from '@/features/paperwork-verification/paperworkVerificationEntry'
import { markVerifySource } from '@/features/paperwork-verification/verifySource'
import { currentReverificationDestination, featureReverificationPath } from '@/utils/kyc-reverification'
import { CARD_MIN_BALANCE_USD } from '@/features/card/cardAddMoney'
import type { CardPendingApplication } from '@/features/card/cardViewState'

const CARD_ISSUANCE_WAIT_MS = 12_000
const CARD_ISSUANCE_POLL_MS = 2_000

/**
 * flow hook for the card page — owns every behaviour so the page stays dumb
 * (same model as features/home/useHomeFlow).
 */
export function useCardFlow() {
    const t = useTranslations('card')
    const queryClient = useQueryClient()
    const { user, fetchUser } = useAuth()
    const userId = user?.user?.userId
    const activation = useKycFeatureActivation('card', { automatic: false })
    const {
        balance,
        availableSpendableBalance,
        hasSufficientSpendableBalance,
        spendableBalanceState,
        isSpendableBalanceUnavailable,
        retryBalance,
    } = useWallet()
    const isBalanceUnavailable =
        Boolean(isSpendableBalanceUnavailable) ||
        spendableBalanceState?.status === 'unavailable' ||
        (spendableBalanceState?.status === 'stale' && spendableBalanceState.failed)
    const isCardFunded = !isBalanceUnavailable && hasSufficientSpendableBalance(CARD_MIN_BALANCE_USD)
    const [fundingRequired, setFundingRequired] = useState(false)
    useEffect(() => {
        if (isCardFunded) setFundingRequired(false)
    }, [isCardFunded])

    const {
        data: cardInfo,
        isLoading: cardInfoLoading,
        error: cardInfoError,
        refetch: refetchCardInfo,
    } = useQuery<CardInfoResponse>({
        queryKey: ['card-info', userId],
        queryFn: () => cardApi.getInfo(),
        enabled: !!userId,
        staleTime: 30_000,
    })

    const [pendingApplication, setPendingApplication] = useState<CardPendingApplication | null>(null)
    // Why the card gate holds the card; read only while the hold shows.
    const [holdReason, setHoldReason] = useState<CardHoldReason | null>(null)
    const {
        overview,
        isLoading: overviewLoading,
        error: overviewError,
        refetch: refetchOverview,
    } = useRainCardOverview({
        pendingApplication: pendingApplication === 'pending',
    })
    // `isCardFunded` sums the smart account and Rain collateral. Both must be fresh
    // read values: a failed first read, a failed refetch over retained query data, or
    // an unavailable Rain balance must not read as a known current funding gap.
    const isBalanceKnown = !isBalanceUnavailable && balance !== undefined && isRainBalanceKnown(overview)
    const needsFundingBeforeApply =
        !overview?.status.hasApplication && overview?.status.railStatus !== 'ENABLED' && !isCardFunded
    // Grant-only here: the Home prompt owns the funding state read.
    const { grant: grantFunding } = useRainFunding({ enabled: false })
    // The existing card permission, for a re-issue on the existing card path.
    const { serializeGrant } = useGrantSessionKey()
    // Which terms the card screen shows: the server's funding decision.
    const fundingAccess = useCardFundingAccess()
    // Latest user and connected wallet, read at the start of a callback and
    // after every await: a switch sends and signs nothing further.
    const { address: connectedAddress } = useZeroDev()
    const identityRef = useRef({ userId, connectedAddress })
    identityRef.current = { userId, connectedAddress }
    const { capabilities, railsForProvider, nextActionsForRail, isLoading: capabilitiesLoading } = useCapabilities()
    const residenceAddressStep = overview?.status.hasApplication
        ? null
        : residenceAddressEntry(capabilities.features?.card, capabilities.nextActions)
    const addressBlockedRef = useRef(false)
    addressBlockedRef.current = residenceAddressStep !== null
    const addressStartingRef = useRef(false)
    const [addressStarting, setAddressStarting] = useState(false)
    const [addressPoll, setAddressPoll] = useState(0)
    useEffect(() => {
        addressStartingRef.current = false
        setAddressStarting(false)
    }, [userId])
    const refreshResidenceAddress = useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: [USER] })
        void queryClient.invalidateQueries({ queryKey: [RAIN_CARD_OVERVIEW_QUERY_KEY] })
        setAddressPoll((value) => value + 1)
    }, [queryClient])
    // A read-only, bounded wait. Reopening the page or Refresh starts another window.
    useEffect(() => {
        if (!residenceAddressStep || !userId) return
        let reads = 0
        const timer = setInterval(() => {
            if (++reads >= 24) clearInterval(timer)
            void queryClient.invalidateQueries({ queryKey: [USER] })
        }, 5000)
        return () => clearInterval(timer)
    }, [residenceAddressStep, userId, addressPoll, queryClient])
    const cardRail = railsForProvider('rain')[0]
    const reasonCode = cardRail?.reason?.code ?? null
    const applicationStatus = overview?.status.applicationStatus ?? null
    const railStatus = overview?.status.railStatus ?? null
    const hasOverviewStatus = !!overview?.status
    const showsCapabilityReason =
        !!overview?.status.hasApplication && railStatus !== 'PENDING' && railStatus !== 'ENABLED'
    const userFetching = useIsFetching({ queryKey: [USER] })
    const lastOverviewStatusRef = useRef<{
        userId: string
        railStatus: string | null
        applicationStatus: string | null
    } | null>(null)
    useEffect(() => {
        if (!userId) {
            lastOverviewStatusRef.current = null
            return
        }
        if (!hasOverviewStatus) return
        const previous = lastOverviewStatusRef.current
        lastOverviewStatusRef.current = { userId, railStatus, applicationStatus }
        const firstSight = previous?.userId !== userId
        const changed =
            !!previous &&
            !firstSight &&
            (previous.railStatus !== railStatus || previous.applicationStatus !== applicationStatus)
        // The cached profile can predate the first overview, so a screen that shows the capability reason refreshes it once.
        if (changed || (firstSight && showsCapabilityReason)) {
            void queryClient.invalidateQueries({ queryKey: [USER] })
        }
    }, [userId, hasOverviewStatus, railStatus, applicationStatus, showsCapabilityReason, queryClient])
    const { setIsSupportModalOpen } = useModalsContext()
    const onBack = useSafeBack('/home')
    const router = useRouter()

    // Sumsub card-application token — populated when POST /rain/cards reports
    // the user still needs to complete the rain-card-application level.
    const [sumsubToken, setSumsubToken] = useState<string | null>(null)
    const [applyError, setApplyError] = useState<string | null>(null)
    // When backend returns status:'terms-required', we capture it here so
    // the dispatcher can render the terms screen between Sumsub and submit.
    const [pendingTerms, setPendingTerms] = useState<{ isUsResident: boolean } | null>(null)
    // When backend returns status:'country-confirmation-required' (Sumsub
    // address country contradicts the ID-document country), we capture the
    // candidate list here so the dispatcher can render the residence
    // confirmation screen before terms.
    const [pendingCountryConfirmation, setPendingCountryConfirmation] = useState<{ candidates: string[] } | null>(null)
    // Covers the moment between "terms accepted" and "overview refetched with
    // the new card row". Without it the screen would briefly flip back to Add
    // Card mid-apply before the state machine sees the new state.
    const [isIssuing, setIsIssuing] = useState(false)
    // Set when POST /rain/cards answers `geo-blocked` (country on Rain's
    // prohibited-issuance list, detected from the Sumsub address at apply
    // time). Per-mount — the cardInfo refetch it triggers makes the state
    // machine's geoProhibited path own the block durably.
    const [geoBlocked, setGeoBlocked] = useState(false)
    // The plan's refusal of the card: the API's report (`capabilities.features.card`),
    // so it reads the same on every visit. The apply answer bridges the moment
    // before the re-read report carries it; Back dismisses it for this visit.
    const [appliedRefusal, setAppliedRefusal] = useState<string | null>(null)
    const [refusalDismissed, setRefusalDismissed] = useState(false)
    const cardRefusal = refusalOf(capabilities.features?.card)
    // The card is closed for the person's document. Not a plan refusal: Back leaves the page, so nothing dismisses it.
    const [closedForUser, setClosedForUser] = useState<string | null>(null)
    const cardClosed = cardRefusal === CARD_CLOSED_REASON || (closedForUser !== null && closedForUser === userId)
    const reportedRefusal = cardRefusal && !cardClosed && reasonCodeKey(cardRefusal) ? cardRefusal : null
    const planRefusal = refusalDismissed ? null : (reportedRefusal ?? appliedRefusal)
    const setPlanRefusal = useCallback((reason: string | null) => {
        setAppliedRefusal(reason)
        setRefusalDismissed(reason === null)
    }, [])
    // Smart Paperwork Verification: POST /rain/cards answered `questions-required` with the step to ask; the card questions come first.
    const [pendingQuestions, setPendingQuestions] = useState<string | null>(null)
    const [supportRequired, setSupportRequired] = useState<{ userId: string; reason: string } | null>(null)
    const supportRequiredReason = supportRequired && supportRequired.userId === userId ? supportRequired.reason : null
    useEffect(() => {
        setPendingApplication(null)
        setSupportRequired(null)
    }, [userId])

    const issuanceIdentityRef = useRef({ userId, connectedAddress })
    useEffect(() => {
        if (sameIdentity(issuanceIdentityRef.current, { userId, connectedAddress })) return
        issuanceIdentityRef.current = { userId, connectedAddress }
        setIssuanceReadError(false)
        setIssuanceStillCreating(false)
        setIssuanceExpired(false)
        setApplyError(null)
        setPendingApplication(null)
        issuanceDeadlineRef.current = null
        awaitingIssuanceRef.current = false
        issuanceOwnerRef.current = null
    }, [userId, connectedAddress])
    const [issuanceExpired, setIssuanceExpired] = useState(false)
    const [issuanceReadError, setIssuanceReadError] = useState(false)
    const [issuanceStillCreating, setIssuanceStillCreating] = useState(false)
    const issuanceDeadlineRef = useRef<number | null>(null)
    const awaitingIssuanceRef = useRef(false)
    const issuanceOwnerRef = useRef<{ userId: string | undefined; connectedAddress: string | undefined } | null>(null)
    const baseState = computeCardState({
        overview,
        cardInfo,
        overviewLoading,
        cardInfoLoading: cardInfoLoading,
    })
    const ownsIssuance =
        issuanceOwnerRef.current !== null && sameIdentity(issuanceOwnerRef.current, { userId, connectedAddress })
    let state: CardTopLevelState = baseState
    if (awaitingIssuanceRef.current && ownsIssuance && !issuanceExpired && baseState === 'add-card') {
        if (!overview?.status.hasApplication) state = 'pending'
        else if (overview.status.railStatus === 'ENABLED') state = 'creating-card'
    }

    // Fire CARD_STATE_VIEWED on each distinct top-level state entry. Skip the
    // initial 'loading' state — it would inflate the funnel without signal.
    const lastReportedStateRef = useRef<CardTopLevelState | null>(null)
    useEffect(() => {
        if (state === 'loading') return
        if (lastReportedStateRef.current === state) return
        // Wait out a profile refresh so reason_code matches the overview status; reads the client, not the hook, to see a refetch started this commit.
        if (queryClient.isFetching({ queryKey: [USER] }) > 0) return
        posthog.capture(ANALYTICS_EVENTS.CARD_STATE_VIEWED, {
            state,
            previous_state: lastReportedStateRef.current,
            application_status: applicationStatus,
            // A card refused by the plan has no Rain rail, so its reason is the report's refusal.
            reason_code: reasonCode ?? cardRefusal ?? null,
        })
        lastReportedStateRef.current = state
    }, [state, applicationStatus, reasonCode, cardRefusal, userFetching, queryClient])

    // Write-only URL mirror for the computed state. Lets you see at a glance
    // which screen the user is on (?card_state=add-card, etc.) without
    // making the URL the source of truth — manipulating the param has no
    // effect on the rendered screen, the server state still wins. Skips
    // 'loading' to avoid a noisy intermediate value on mount.
    useEffect(() => {
        if (typeof window === 'undefined') return
        if (state === 'loading') return
        const url = new URL(window.location.href)
        if (url.searchParams.get('card_state') === state) return
        url.searchParams.set('card_state', state)
        window.history.replaceState(window.history.state, '', url.toString())
    }, [state])

    const invalidateOverview = useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: [RAIN_CARD_OVERVIEW_QUERY_KEY] })
    }, [queryClient])

    // The identity steps a plan refusal asks for: a supplement, or a restart with another document.
    const kycFlow = useMultiPhaseKycFlow({
        onActionSubmitted: (key) => {
            if (key === RESIDENCE_ADDRESS_ACTION_KEY) refreshResidenceAddress()
        },
        onKycSuccess: () => {
            setPlanRefusal(null)
            setClosedForUser(null)
            // Reset, not refetch: the stored answer is about the replaced document, and its region block would show meanwhile.
            void queryClient.resetQueries({ queryKey: ['card-info', userId] })
            invalidateOverview()
        },
        // The card's own Sumsub resumes from `kyc`; replaying it here started a legacy identity check.
        resumeOnReload: false,
    })
    const startFlowAction = kycFlow.handleStartAction
    const restartIdentity = kycFlow.handleRestartIdentity
    const blockIfFinal = kycFlow.blockIfFinal

    // Proof-of-address self-heal — a dedicated, deliberately tiny flow. The
    // multi-phase KYC machinery (useMultiPhaseKycFlow) is bank-onboarding
    // shaped: its post-approval phase machine polls a mutating endpoint, can
    // fan out to Bridge ToS modals, and completes on rail semantics that never
    // match the Rain PoA lifecycle. Here we only need: mint an action token →
    // open the SDK → on submit, thank the user and refetch. Separate surface
    // from the card-application SumsubKycWrapper below — that one is driven by
    // applyForCard tokens with its own refresh/poll semantics.
    const [poaToken, setPoaToken] = useState<string | null>(null)
    const [poaError, setPoaError] = useState<string | null>(null)
    // Optimistic "we got your document" until the backend webhook flips the
    // rail reason to its own review-wait state (may lag the SDK by seconds).
    const [poaSubmitted, setPoaSubmitted] = useState(false)

    // Legacy Sumsub proof-of-address self-heal (kept for backwards compat with
    // older APIs that emit sumsub:proof_of_address). When the newer rain-hosted
    // PoA action is present, rainHosted takes precedence.
    const poaAction = cardRail
        ? nextActionsForRail(cardRail.id).find(
              (action) => action.kind === 'sumsub' && action.levelKey === 'proof_of_address'
          )
        : undefined
    // Double-click guard: two concurrent initiations race the backend's
    // create-action idempotency into minting two Sumsub actions (the id
    // collision path deliberately mints a suffixed fresh action).
    const poaStartingRef = useRef(false)
    const startProofOfAddressUpload = useCallback(async () => {
        if (poaStartingRef.current) return
        poaStartingRef.current = true
        posthog.capture(ANALYTICS_EVENTS.CARD_SUMSUB_OPENED, { source: 'poa-self-heal' })
        setPoaError(null)
        try {
            const response = await initiateSelfHealResubmission('RAIN')
            // Rain's selfie and ID come first, and only through the identity restart.
            if (response.fallback === 'restart-identity') {
                void restartIdentity()
                return
            }
            if (response.error || !response.data?.token) {
                // Surfaced inline on the status screen — a silent primary CTA on
                // a stuck-application screen is worse than no CTA.
                setPoaError(response.error ?? 'Could not start the upload. Please try again.')
                return
            }
            setPoaToken(response.data.token)
        } finally {
            poaStartingRef.current = false
        }
    }, [restartIdentity])

    // Rain's hosted card-member portal action (proof of address, identity
    // re-upload, additional information, or card terms). Hands off via the
    // shared gesture-bound tab reservation and runs the 60s return settle
    // window while refreshing both /users/me and the Rain card overview.
    const rainHostedAction = cardRail
        ? nextActionsForRail(cardRail.id).find((action) => action.kind === 'rain-hosted')
        : undefined
    const rainHostedKind = rainHostedAction ? rainHostedRemediationKind(rainHostedAction, reasonCode) : undefined
    const {
        start: startRainHosted,
        isStarting: rainHostedStarting = false,
        error: rainHostedError,
        isSettling: rainHostedSettling = false,
        stillPendingAfterReturn: rainHostedStillPending = false,
    } = useHostedVerification('rain-hosted', {
        taskPending: Boolean(rainHostedAction),
        isLoading: capabilitiesLoading,
        onRefresh: invalidateOverview,
    })
    const cardResidenceCountry = (
        approvedResidenceCountry(user?.residence) ??
        user?.residence?.declared?.country ??
        ''
    ).toUpperCase()
    const isUsCardResident = cardResidenceCountry === 'US' || cardResidenceCountry === 'USA'
    const onUploadProofOfAddress =
        poaAction && !poaSubmitted && rainHostedKind !== 'proofOfAddress'
            ? () => void startProofOfAddressUpload()
            : undefined
    const rainHosted =
        rainHostedAction && rainHostedKind
            ? {
                  kind: rainHostedKind,
                  onStart: () => void startRainHosted(),
                  isStarting: rainHostedStarting,
                  isSettling: rainHostedSettling,
                  stillPendingAfterReturn: rainHostedStillPending,
              }
            : undefined
    // needsVerification: Rain's selfie and ID come from a new identity check, which the API then sends to Rain.
    const identityRestartAction = cardRail
        ? nextActionsForRail(cardRail.id).find((action) => action.kind === 'restart-identity')
        : undefined
    const onUploadIdentity = identityRestartAction ? () => void restartIdentity() : undefined

    const informationActions = cardRail
        ? nextActionsForRail(cardRail.id).filter(
              (action) =>
                  action.kind === 'sumsub' &&
                  action.purpose === 'rain-card' &&
                  (action.levelKey === 'tax_identification_number' || action.levelKey === 'birth_details')
          )
        : []
    const [informationSession, setInformationSession] = useState<{ key: string; token: string } | null>(null)
    const [informationError, setInformationError] = useState<string | null>(null)
    const informationStartingRef = useRef<object | null>(null)
    const informationUserRef = useRef(userId)
    informationUserRef.current = userId
    useEffect(() => {
        setInformationSession(null)
        setInformationError(null)
        return () => {
            informationStartingRef.current = null
        }
    }, [userId])
    const startInformationAction = useCallback(
        async (key: string) => {
            if (!userId || informationStartingRef.current || informationSession) return
            const attempt = {}
            informationStartingRef.current = attempt
            setInformationError(null)
            try {
                const response = await startKycAction(key)
                if (informationStartingRef.current !== attempt || informationUserRef.current !== userId) return
                if (response.fallback === 'restart-identity') {
                    void restartIdentity()
                    return
                }
                if (response.error || !response.data?.token) {
                    setInformationError(
                        response.code ? t('informationStartFailed') : (response.error ?? t('informationStartFailed'))
                    )
                    return
                }
                setInformationSession({ key, token: response.data.token })
            } catch {
                if (informationStartingRef.current === attempt && informationUserRef.current === userId) {
                    setInformationError(t('informationStartFailed'))
                }
            } finally {
                if (informationStartingRef.current === attempt) informationStartingRef.current = null
            }
        },
        [userId, informationSession, t, restartIdentity]
    )
    const refreshInformationToken = useCallback(async () => {
        if (!informationSession) throw new Error('No card information action to refresh')
        const response = await startKycAction(informationSession.key)
        if (!response.data?.token) throw new Error(response.error ?? 'Failed to refresh token')
        return response.data.token
    }, [informationSession])

    // Once the backend's own state takes over (the rail's sumsub action gives
    // way to the review-wait state, an approval, or a different ask), drop the
    // optimistic banner so a later re-offered upload isn't suppressed until
    // remount.
    useEffect(() => {
        if (poaSubmitted && !poaAction) setPoaSubmitted(false)
    }, [poaSubmitted, poaAction])

    // Routes a non-incomplete apply response to the right next screen. Shared
    // by the user-initiated apply path and the post-Sumsub poll, since both
    // need the same main-kyc-required / terms-required / default fan-out.
    // The `incomplete` branch is caller-specific (open Sumsub vs keep polling)
    // and stays inline. A held claim is not a successful application.
    const advanceFromApplyResponse = useCallback(
        (res: ApplyForCardResponse): boolean => {
            if (res.status === 'feature-reverification-required' && 'reverification' in res) {
                if (!isMountedRef.current) return false
                setSumsubToken(null)
                router.push(featureReverificationPath(res.reverification.entry, currentReverificationDestination()))
                return false
            }
            if (res.status === 'requires-support') {
                setPendingApplication(null)
                setPendingTerms(null)
                setPendingCountryConfirmation(null)
                setPendingQuestions(null)
                setApplyError(null)
                const reason = 'reason' in res && typeof res.reason === 'string' ? res.reason : 'requires-support'
                if (userId) setSupportRequired({ userId, reason })
                return false
            }
            setSupportRequired(null)
            const pendingWithoutProvider = res.status === 'pending' && !('rainUserId' in res && res.rainUserId)
            const heldFor = res.status === 'pending' && 'holdReason' in res ? res.holdReason : undefined
            if (res.status === 'pending-identity' || pendingWithoutProvider) {
                setPendingTerms(null)
                setPendingCountryConfirmation(null)
                // Nothing reached Rain. When the card gate holds the card it says why, and the hold shows the
                // person's step, one-shot users included (TASK-24764). Without a reason, a one-shot user's held
                // claim is replayed by a job; for anyone else work on the account holds the card and nothing
                // re-applies by itself: the person applies again when they come back.
                setHoldReason(heldFor ?? null)
                setPendingApplication(
                    res.status === 'pending-identity'
                        ? 'pending-identity'
                        : heldFor || user?.identityVerification?.oneShot !== true
                          ? 'setup-hold'
                          : 'pending'
                )
                awaitingIssuanceRef.current = false
                invalidateOverview()
                return !pendingWithoutProvider
            }
            setPendingApplication(null)
            // Main applicant is missing a doc Rain requires (e.g. SELFIE
            // after liveness was added to the level). Open WebSDK at the
            // MAIN level — Sumsub asks only for the missing step. Same
            // wrapper handles both action and main-level tokens.
            if (res.status === 'main-kyc-required' && 'sumsubAccessToken' in res) {
                if (blockIfFinal()) return true
                setSumsubToken(res.sumsubAccessToken)
                posthog.capture(ANALYTICS_EVENTS.CARD_SUMSUB_OPENED)
                return true
            }
            // Conflicting residence evidence — collect the user's pick before
            // anything reaches Rain. Cleared once a later response advances
            // past it (the answer is persisted server-side).
            if (res.status === 'country-confirmation-required' && 'candidates' in res) {
                setPendingTerms(null)
                setPendingCountryConfirmation({ candidates: res.candidates })
                return true
            }
            if (res.status === 'terms-required' && 'isUsResident' in res) {
                setPendingCountryConfirmation(null)
                setPendingTerms({ isUsResident: res.isUsResident })
                return true
            }
            if ('reason' in res && res.reason === CARD_CLOSED_REASON) {
                setPendingTerms(null)
                setPendingCountryConfirmation(null)
                setClosedForUser(userId ?? null)
                void fetchUser()
                return true
            }
            // Terminal regulatory block from the BE gate. This can fire
            // mid-funnel for Sumsub-only users whose country is unknown until
            // their address lands (cardInfo.geoProhibited couldn't catch them
            // up front). Local flag renders the screen immediately — without
            // it the user would bounce back to add-card with a generic error
            // and an apply button that can never succeed. The cardInfo refetch
            // lets the state machine own the block on subsequent visits.
            if (res.status === 'geo-blocked') {
                setPendingTerms(null)
                setPendingCountryConfirmation(null)
                setGeoBlocked(true)
                void refetchCardInfo()
                return true
            }
            if (res.status === 'questions-required' && 'step' in res) {
                setPendingTerms(null)
                setPendingCountryConfirmation(null)
                setPendingQuestions(res.step)
                return true
            }
            if (res.status === 'provider-not-in-plan' && 'message' in res) {
                setPendingTerms(null)
                setPendingCountryConfirmation(null)
                const reason = 'reason' in res ? res.reason : undefined
                if (reason === 'requirements_missing') void startFlowAction('supplement:rain')
                else if (reason && reasonCodeKey(reason)) {
                    setPlanRefusal(reason)
                    void fetchUser()
                } else setApplyError(res.message)
                return true
            }
            // pending / already-applied → state machine routes based on overview.
            setPendingTerms(null)
            setPendingCountryConfirmation(null)
            // 'pending' promises a card. If the follow-up card-create fails
            // (e.g. Rain 400 on virtualCardArt during the inline auto-issue)
            // the backend still answers 'pending', the rail lands ENABLED with
            // no card, and the state machine routes back to add-card — which
            // read as a silent reset. Remember the promise so that landing
            // surfaces a retryable error instead (effect below).
            if (res.status === 'pending') {
                issuanceOwnerRef.current = { userId, connectedAddress }
                awaitingIssuanceRef.current = true
                setPendingApplication('pending')
                setIssuanceExpired(false)
                setIssuanceReadError(false)
                setIssuanceStillCreating(false)
                issuanceDeadlineRef.current = null
            }
            invalidateOverview()
            return true
        },
        [
            invalidateOverview,
            refetchCardInfo,
            startFlowAction,
            router,
            setPlanRefusal,
            fetchUser,
            blockIfFinal,
            user?.identityVerification?.oneShot,
            userId,
            connectedAddress,
        ]
    )

    // The approval event can arrive before the card row commits. Read the
    // overview for a short window, then offer retry only after a fresh empty
    // response. A failed read remains an unknown state.
    useEffect(() => {
        if (!awaitingIssuanceRef.current) return
        if (!issuanceOwnerRef.current || !sameIdentity(issuanceOwnerRef.current, { userId, connectedAddress })) {
            awaitingIssuanceRef.current = false
            issuanceOwnerRef.current = null
            issuanceDeadlineRef.current = null
            setIssuanceReadError(false)
            setIssuanceExpired(false)
            setApplyError(null)
            return
        }
        if (overview?.status.hasApplication) setPendingApplication(null)
        if (baseState === 'active') {
            setIssuanceReadError(false)
            awaitingIssuanceRef.current = false
            issuanceOwnerRef.current = null
            void offerPushPrompt(PUSH_PROMPT_TRIGGERS.CARD_READY)
            return
        }
        if (
            baseState !== 'loading' &&
            baseState !== 'add-card' &&
            baseState !== 'creating-card' &&
            baseState !== 'pending' &&
            baseState !== 'manual-review'
        ) {
            awaitingIssuanceRef.current = false
            issuanceOwnerRef.current = null
        }
    }, [baseState, userId, connectedAddress, overview?.status.hasApplication])

    const refreshIssuanceRef = useRef(refetchOverview)
    refreshIssuanceRef.current = refetchOverview
    const translateIssuanceRef = useRef(t)
    translateIssuanceRef.current = t
    // The served state decides: the API still issuing reads as still creating; an application with
    // nothing held and nothing issuing reads as a failed issue. Returns whether the card is still on its way.
    const finishIssuanceWait = useCallback((data: typeof overview): boolean => {
        if (!data) return false
        const served = servedCardState(data)
        if (served === 'creating-card') {
            setIssuanceStillCreating(true)
            return true
        }
        if (served === 'add-card' && data.status.hasApplication) {
            awaitingIssuanceRef.current = false
            issuanceOwnerRef.current = null
            setIssuanceExpired(true)
            setApplyError(translateIssuanceRef.current('page.issueFailed'))
        }
        return false
    }, [])

    useEffect(() => {
        if (
            state !== 'creating-card' ||
            overviewError ||
            issuanceReadError ||
            issuanceStillCreating ||
            !refreshIssuanceRef.current
        )
            return
        // A served creating-card the user did not start here has no wait to bound: the overview poll ends it.
        const owner = issuanceOwnerRef.current
        if (!owner) return
        const deadline = issuanceDeadlineRef.current ?? Date.now() + CARD_ISSUANCE_WAIT_MS
        issuanceDeadlineRef.current = deadline
        if (Date.now() >= deadline) {
            setIssuanceReadError(true)
            return
        }
        const ownsAttempt = () => issuanceOwnerRef.current === owner && sameIdentity(owner, identityRef.current)
        let stopped = false
        let busy = false
        const timer = setInterval(() => {
            if (stopped || busy || !ownsAttempt() || Date.now() >= deadline) return
            busy = true
            void refreshIssuanceRef.current({ cancelRefetch: false }).then((result) => {
                busy = false
                if (stopped || !ownsAttempt()) return
                if (result.isError) {
                    clearInterval(timer)
                    setIssuanceReadError(true)
                }
            })
        }, CARD_ISSUANCE_POLL_MS)
        const timeout = setTimeout(
            () => {
                clearInterval(timer)
                if (stopped || !ownsAttempt()) return
                stopped = true
                const query = queryClient.getQueryState([RAIN_CARD_OVERVIEW_QUERY_KEY, userId])
                const current =
                    query?.status === 'success' &&
                    query.fetchStatus === 'idle' &&
                    query.dataUpdatedAt > deadline - CARD_ISSUANCE_WAIT_MS
                        ? (query.data as typeof overview)
                        : undefined
                if (busy || !current) {
                    setIssuanceStillCreating(true)
                } else {
                    finishIssuanceWait(current)
                }
            },
            Math.max(0, deadline - Date.now())
        )
        return () => {
            stopped = true
            clearInterval(timer)
            clearTimeout(timeout)
        }
    }, [
        state,
        userId,
        connectedAddress,
        overviewError,
        issuanceReadError,
        issuanceStillCreating,
        finishIssuanceWait,
        queryClient,
    ])

    const retryIssuance = useCallback(async () => {
        const owner = issuanceOwnerRef.current
        if (!owner || !sameIdentity(owner, identityRef.current) || !refreshIssuanceRef.current) return
        const result = await refreshIssuanceRef.current({ cancelRefetch: false })
        if (issuanceOwnerRef.current !== owner || !sameIdentity(owner, identityRef.current) || result.isError) return
        const stillCreating =
            !!issuanceDeadlineRef.current &&
            Date.now() >= issuanceDeadlineRef.current &&
            finishIssuanceWait(result.data)
        setIssuanceReadError(false)
        setIssuanceStillCreating(stillCreating)
    }, [finishIssuanceWait])

    const identityStatus = user?.identityVerification?.status
    const needsIdentityPlan = !identityStatus || identityStatus === 'not_started'

    const openVerification = useCallback(
        (path: string) => {
            setSumsubToken(null)
            if (path === '/verify') markVerifySource('card')
            router.push(path)
        },
        [router]
    )

    const followIdentityStartRefusal = useCallback(
        (error: unknown) => {
            const path = error instanceof ApiError ? identityStartRefusalPath(error.code) : null
            if (!path) return false
            openVerification(path)
            return true
        },
        [openVerification]
    )

    // The user picked their residence country on the confirmation screen.
    // Re-apply with the pick — the backend validates it against its own
    // candidate recompute, repairs the Sumsub data, and usually answers
    // `terms-required` next.
    const handleConfirmCountry = useCallback(
        async (countryCode: string) => {
            // Bound to the account this callback was made for, like submitApplication.
            const startedFor = { userId, connectedAddress }
            const changed = () => !sameIdentity(identityRef.current, startedFor)
            if (changed()) return
            setApplyError(null)
            posthog.capture(ANALYTICS_EVENTS.CARD_COUNTRY_CONFIRMED, { country: countryCode })
            try {
                if (!(await activation.activate()) || changed() || addressBlockedRef.current) return
                const res = await rainApi.applyForCard({ confirmedResidenceCountry: countryCode })
                if (changed()) return
                // Caller-specific `incomplete` branch (advanceFromApplyResponse
                // deliberately doesn't handle it): the applicant regressed
                // between the mismatch response and the confirm call — open the
                // WebSDK instead of silently dumping the user on the entry
                // screen via the default overview-invalidate arm.
                if (res.status === 'incomplete' && 'sumsubAccessToken' in res) {
                    setPendingCountryConfirmation(null)
                    if (blockIfFinal()) return
                    setSumsubToken(res.sumsubAccessToken)
                    posthog.capture(ANALYTICS_EVENTS.CARD_SUMSUB_OPENED)
                    return
                }
                advanceFromApplyResponse(res)
            } catch (e) {
                if (changed() || followIdentityStartRefusal(e)) return
                const message = e instanceof Error ? e.message : t('page.confirmCountryFailed')
                console.error('[card apply] country confirm error:', e)
                setApplyError(message)
                posthog.capture(ANALYTICS_EVENTS.CARD_APPLY_FAILED, { error_message: message })
            }
        },
        [
            advanceFromApplyResponse,
            userId,
            connectedAddress,
            t,
            activation.activate,
            blockIfFinal,
            followIdentityStartRefusal,
        ]
    )

    // Returns the response only when the application went through to a state
    // that can carry the funding permission; undefined on every other outcome.
    const submittingApplication = useRef<object | null>(null)
    const submitApplication = useCallback(
        async (termsAccepted = false, serializedApproval?: string) => {
            const attempt = {}
            const oneShot = user?.identityVerification?.oneShot === true
            if (oneShot && submittingApplication.current) return undefined
            if (oneShot) submittingApplication.current = attempt
            try {
                // Bound to the account this callback was made for: one captured
                // before a switch sends nothing, and a response that lands after
                // one changes nothing.
                const startedFor = { userId, connectedAddress }
                const changed = () => !sameIdentity(identityRef.current, startedFor)
                const issuanceOwner = issuanceOwnerRef.current
                if (changed() || (issuanceOwner && sameIdentity(issuanceOwner, startedFor))) return undefined
                if (addressBlockedRef.current) {
                    if (residenceAddressStep === 'required' || residenceAddressStep === 'rejected') {
                        if (addressStartingRef.current) return undefined
                        addressStartingRef.current = true
                        setAddressStarting(true)
                        try {
                            await startFlowAction(RESIDENCE_ADDRESS_ACTION_KEY)
                        } finally {
                            if (!changed()) {
                                addressStartingRef.current = false
                                setAddressStarting(false)
                            }
                        }
                    }
                    return undefined
                }
                // A cached display balance cannot unlock a new application. Existing
                // applications and approved reissues retain their recovery paths.
                if (needsFundingBeforeApply) {
                    setFundingRequired(true)
                    setPendingTerms(null)
                    return undefined
                }
                setApplyError(null)
                posthog.capture(ANALYTICS_EVENTS.CARD_APPLY_ATTEMPTED, {
                    terms_accepted: termsAccepted,
                    with_session_key: !!serializedApproval,
                })
                try {
                    if (needsIdentityPlan) {
                        const path = await paperworkVerificationEntryRoute({})
                        if (changed()) return undefined
                        if (path) {
                            openVerification(path)
                            return undefined
                        }
                    }
                    if (!(await activation.activate()) || changed() || addressBlockedRef.current) return undefined
                    const res = await rainApi.applyForCard({
                        termsAccepted,
                        ...(serializedApproval ? { serializedApproval } : {}),
                    })
                    if (changed()) return undefined
                    const needsSumsub = res.status === 'incomplete' && 'sumsubAccessToken' in res
                    if (!needsSumsub && !advanceFromApplyResponse(res)) return undefined
                    if (termsAccepted && res.status === 'pending' && userId) {
                        writeStoredValue(`card_issuance_celebration_pending_v1:${userId}`, '1')
                    }
                    posthog.capture(ANALYTICS_EVENTS.CARD_APPLY_SUCCEEDED, { outcome: res.status })
                    if (needsSumsub) {
                        if (blockIfFinal()) return undefined
                        setSumsubToken(res.sumsubAccessToken)
                        posthog.capture(ANALYTICS_EVENTS.CARD_SUMSUB_OPENED)
                        return undefined
                    }
                    return res
                } catch (e) {
                    if (changed() || followIdentityStartRefusal(e)) return undefined
                    // A re-issue whose card permission signature the chain would refuse.
                    const message =
                        wireErrorCode(e) === API_ERROR_CODES.CARD_APPROVAL_SIGNATURE_REJECTED
                            ? t('page.setupSignatureRejected')
                            : e instanceof Error
                              ? e.message
                              : t('page.applyFailed')
                    console.error('[card apply] error:', e)
                    setApplyError(message)
                    posthog.capture(ANALYTICS_EVENTS.CARD_APPLY_FAILED, { error_message: message })
                    return undefined
                }
            } finally {
                if (submittingApplication.current === attempt) submittingApplication.current = null
            }
        },
        [
            advanceFromApplyResponse,
            residenceAddressStep,
            startFlowAction,
            needsFundingBeforeApply,
            userId,
            connectedAddress,
            t,
            activation.activate,
            user?.identityVerification?.oneShot,
            needsIdentityPlan,
            openVerification,
            blockIfFinal,
            followIdentityStartRefusal,
        ]
    )

    const handleApply = useCallback(
        async (termsAccepted = false) => {
            await submitApplication(termsAccepted)
        },
        [submitApplication]
    )

    // `consent` is the funding authorization when the terms screen showed the
    // managed path, and null when it showed the existing card path.
    const handleAcceptTerms = useCallback(
        async (consent: RainFundingConsent | null) => {
            const canGrant = !!overview?.status?.contractAddress && !!overview?.status?.coordinatorAddress
            posthog.capture(ANALYTICS_EVENTS.CARD_TERMS_ACCEPTED, {
                is_reissue: canGrant,
                is_us_resident: pendingTerms?.isUsResident ?? false,
            })
            // The account this callback was made for. One captured before a
            // switch reads, sends and signs nothing for the next account.
            const startedFor = { userId, connectedAddress }
            const changed = () => !sameIdentity(identityRef.current, startedFor)
            if (changed() || addressBlockedRef.current) return
            const shownPath = consent ? 'managed' : 'legacy'

            setIsIssuing(true)
            setApplyError(null)
            try {
                // The decision the screen was built on may be stale: read it
                // again before anything is signed or sent. Unknown stops here.
                let access: RainFundingAccess
                try {
                    access = await rainApi.getFundingAccess()
                } catch {
                    if (!changed()) setApplyError(t('page.setupFailed'))
                    return
                }
                if (changed() || addressBlockedRef.current) return
                queryClient.setQueryData(fundingAccessQueryKey(startedFor), access)
                // The person accepted the text of one path. If the decision moved
                // to the other, nothing is applied or signed: the screen shows
                // the current path to accept again. A managed account never
                // goes back to the existing permission.
                const freshPath = fundingSetupPath(access)
                if (freshPath !== shownPath) {
                    setApplyError(t('funding.termsChanged'))
                    return
                }

                if (consent) {
                    // A first-time applicant has no collateral contract yet.
                    // Read before the apply: the state the person accepted on.
                    const collateralReady = isCollateralReady(overview?.status)
                    const res = await submitApplication(true)
                    // This consent belongs to the account and wallet it was
                    // given for: after a switch it never starts the next
                    // account's enrollment.
                    if (changed()) return
                    // The permission follows the application, and only onto a
                    // card whose collateral exists. Otherwise, and after a
                    // cancelled or failed tap, the card screen and the Home
                    // prompt ask again until the backend reports it ready.
                    if (collateralReady && res && (res.status === 'pending' || res.status === 'ENABLED')) {
                        await grantFunding(consent, startedFor)
                    }
                    return
                }

                // The existing card path. First-time apply has no collateral
                // contracts yet: the card permission follows on Home after issuance.
                // The balance gate stops a new application before any signature.
                if (!canGrant || needsFundingBeforeApply) {
                    await submitApplication(true)
                    return
                }
                // Re-issue with contracts in place: the permission is signed in
                // the same flow, before the card is created. A cancelled or
                // failed signature creates no card.
                const tap = await serializeGrant(startedFor)
                if (changed()) return
                if (!tap.ok) {
                    setApplyError(
                        tap.error.kind === 'user-cancelled' ? t('page.setupCancelled') : t('page.setupFailed')
                    )
                    return
                }
                await submitApplication(true, tap.serialized)
            } finally {
                setIsIssuing(false)
            }
        },
        [
            submitApplication,
            overview,
            pendingTerms,
            grantFunding,
            serializeGrant,
            needsFundingBeforeApply,
            userId,
            connectedAddress,
            queryClient,
            t,
        ]
    )

    // Distinguishes "user finished the applicant action" from "user closed the
    // modal without finishing" — without this both paths would fire
    // CARD_SUMSUB_CLOSED and inflate the abandonment number.
    const sumsubCompletedRef = useRef(false)

    // Aborts the post-Sumsub poll on unmount so we don't burn 15 sequential
    // fetches (and setState on an unmounted component) when an impatient user
    // navigates away from the pending screen mid-poll.
    const pollAbortRef = useRef<AbortController | null>(null)
    const isMountedRef = useRef(true)
    useEffect(() => {
        // Re-armed on run, not just cleared on cleanup: StrictMode's dev
        // mount→cleanup→mount would otherwise leave the flag false for good.
        isMountedRef.current = true
        return () => {
            isMountedRef.current = false
            pollAbortRef.current?.abort()
        }
    }, [])

    const handleSumsubComplete = useCallback(async () => {
        const startedFor = { userId, connectedAddress }
        const changed = () => !sameIdentity(identityRef.current, startedFor)
        if (changed() || addressBlockedRef.current) return
        sumsubCompletedRef.current = true
        posthog.capture(ANALYTICS_EVENTS.CARD_SUMSUB_COMPLETED)
        setSumsubToken(null)
        setApplyError(null)
        setIsIssuing(true)

        pollAbortRef.current?.abort()
        const controller = new AbortController()
        pollAbortRef.current = controller

        try {
            if (!(await activation.activate()) || changed() || addressBlockedRef.current || controller.signal.aborted)
                return
            // Two-stage poll. First wait for the webhook-stamped readiness flag
            // (cheap, DB-only, safe at 1s cadence). Once Sumsub has reviewed
            // rain-requirements GREEN, fall through to the existing apply poll.
            //
            // Previous behaviour: single-stage `pollUntilApplyAdvances` against
            // POST /rain/cards — every iteration hit Sumsub for `moveToLevel` +
            // `getApplicant` + `getQuestionnaireAnswers`. ~75 Sumsub round-trips
            // per stuck user, AND the WebSDK got re-opened on every `incomplete`
            // in the race window, showing the user "verification is taking
            // longer than expected" (Barbara F-M's 2026-06-02 Crisp escalation).
            const readyResult = await pollUntilReady({
                fetchReadiness: () => rainApi.getCardApplyReadiness(),
                intervalMs: 1000,
                timeoutMs: 30000,
                signal: controller.signal,
            })
            if (controller.signal.aborted) return
            if (readyResult === false) {
                setApplyError(t('page.verificationSlow'))
                return
            }

            // Sumsub is GREEN — single apply call should now advance past
            // `incomplete`. Keep `pollUntilApplyAdvances` as a thin safety net
            // for the rare case where the webhook flag landed but the
            // applicant state hasn't fully propagated (e.g. read-replica lag).
            const res = await pollUntilApplyAdvances({
                fetchApply: async () => {
                    if (changed() || addressBlockedRef.current) throw new Error('Card prerequisites changed')
                    return rainApi.applyForCard({ termsAccepted: false })
                },
                intervalMs: 1000,
                timeoutMs: 5000,
                signal: controller.signal,
            })
            if (controller.signal.aborted || changed()) return
            if (!res) {
                setApplyError(t('page.verificationSlow'))
                return
            }
            if (advanceFromApplyResponse(res))
                posthog.capture(ANALYTICS_EVENTS.CARD_APPLY_SUCCEEDED, { outcome: res.status })
        } catch (e) {
            if (controller.signal.aborted || changed() || followIdentityStartRefusal(e)) return
            const message = e instanceof Error ? e.message : t('page.applyFailed')
            console.error('[card apply] post-sumsub poll error:', e)
            setApplyError(message)
            posthog.capture(ANALYTICS_EVENTS.CARD_APPLY_FAILED, { error_message: message })
        } finally {
            // Release the issuance gate on EVERY exit, aborts included. Keying
            // this on `aborted` latched `isIssuing` true forever whenever the
            // poll was cancelled while the page stayed mounted — and nothing
            // else ever clears it, so the user was stranded on the pending
            // spinner (Android: the only way out was the hardware back). The
            // ownership check keeps a superseded run from clearing the gate its
            // successor now owns.
            if (isMountedRef.current && pollAbortRef.current === controller) setIsIssuing(false)
        }
    }, [advanceFromApplyResponse, t, activation.activate, userId, connectedAddress, followIdentityStartRefusal])

    const handleSumsubClose = useCallback(() => {
        if (!sumsubCompletedRef.current) {
            posthog.capture(ANALYTICS_EVENTS.CARD_SUMSUB_CLOSED)
        }
        sumsubCompletedRef.current = false
        setSumsubToken(null)
    }, [])

    const handleSumsubRefreshToken = useCallback(async () => {
        const startedFor = { userId, connectedAddress }
        if (
            addressBlockedRef.current ||
            !(await activation.activate()) ||
            !sameIdentity(identityRef.current, startedFor) ||
            addressBlockedRef.current
        )
            return ''
        if (needsIdentityPlan) {
            const path = await paperworkVerificationEntryRoute({})
            if (!sameIdentity(identityRef.current, startedFor)) return ''
            if (path) {
                openVerification(path)
                return ''
            }
        }
        const res = await rainApi.applyForCard({ termsAccepted: false }).catch((error: unknown) => {
            if (!sameIdentity(identityRef.current, startedFor) || followIdentityStartRefusal(error)) return null
            throw error
        })
        if (!res || !sameIdentity(identityRef.current, startedFor)) return ''
        if ((res.status === 'incomplete' || res.status === 'main-kyc-required') && 'sumsubAccessToken' in res) {
            return res.sumsubAccessToken
        }
        // Edge case: the user became "ready" between initial apply and the
        // refresh attempt. Close the modal and continue the non-Sumsub path.
        setSumsubToken(null)
        advanceFromApplyResponse(res)
        return ''
    }, [
        advanceFromApplyResponse,
        activation.activate,
        userId,
        connectedAddress,
        followIdentityStartRefusal,
        needsIdentityPlan,
        openVerification,
    ])

    // Preserve an interrupted Sumsub session for installed Android PWAs that
    // remain reachable until the native migration cutoff.
    useSumsubReloadResume(sumsubToken !== null ? {} : null, async (_state, { consume }) => {
        const startedFor = { userId, connectedAddress }
        if (addressBlockedRef.current) return false
        if (
            !(await activation.activate({ beforeRedirect: consume })) ||
            !sameIdentity(identityRef.current, startedFor) ||
            addressBlockedRef.current
        )
            return false
        const current = () => sameIdentity(identityRef.current, startedFor)
        const redirect = async (path: string) => {
            await consume()
            if (current()) openVerification(path)
        }
        if (needsIdentityPlan) {
            const path = await paperworkVerificationEntryRoute({})
            if (!current()) return false
            if (path) {
                await redirect(path)
                return false
            }
        }
        const res = await rainApi.applyForCard({ termsAccepted: false }).catch(async (error: unknown) => {
            if (!current()) return null
            const path = error instanceof ApiError ? identityStartRefusalPath(error.code) : null
            if (!path) throw error
            await redirect(path)
            return null
        })
        if (!res || !current()) return false
        if ((res.status === 'incomplete' || res.status === 'main-kyc-required') && 'sumsubAccessToken' in res) {
            if (blockIfFinal()) return false
            setSumsubToken(res.sumsubAccessToken)
            posthog.capture(ANALYTICS_EVENTS.CARD_SUMSUB_OPENED, { resumed: true })
            return true
        }
        if (res.status === 'feature-reverification-required') await consume()
        if (sameIdentity(identityRef.current, startedFor)) advanceFromApplyResponse(res)
        return false
    })

    // The card answers are saved and the card joined the saved features: apply again.
    const handleQuestionsDone = useCallback(() => {
        setPendingQuestions(null)
        void handleApply(false)
    }, [handleApply])

    return {
        activation,
        // data
        user,
        isCardFunded,
        isBalanceKnown,
        isBalanceUnavailable,
        retryBalance,
        /**
         * The spendable dollars the funding step names the gap from: the same live total `isCardFunded`
         * gates on, so the gap reaches 0 exactly when the step counts as funded. Undefined until known.
         */
        spendableUsd:
            isBalanceKnown && availableSpendableBalance !== undefined
                ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
                : undefined,
        needsFundingBeforeApply,
        /** Which card terms to show: `managed` | `legacy`, undefined while unknown. */
        termsFundingPath: fundingAccess.setupPath,
        fundingAccessLoading: fundingAccess.isLoading,
        refetchFundingAccess: fundingAccess.refetch,
        fundingRequired,
        fetchUser,
        cardInfo,
        cardInfoError,
        refetchCardInfo,
        refetchOverview,
        retryIssuance,
        issuanceStillCreating: issuanceStillCreating && ownsIssuance && state === 'creating-card',
        issuanceReadError: issuanceReadError && ownsIssuance && state === 'creating-card',
        overview,
        overviewError,
        capabilitiesLoading,
        railsForProvider,
        // computed state
        residenceAddressStep,
        addressStarting,
        refreshResidenceAddress,
        state,
        // apply flow
        applyError,
        supportRequiredReason,
        setApplyError,
        pendingTerms,
        setPendingTerms,
        pendingCountryConfirmation,
        setPendingCountryConfirmation,
        isIssuing,
        cardClosed,
        geoBlocked,
        planRefusal,
        setPlanRefusal,
        pendingQuestions,
        pendingApplication,
        holdReason: pendingApplication === 'setup-hold' ? holdReason : null,
        setPendingQuestions,
        handleQuestionsDone,
        kycFlow,
        handleApply,
        handleConfirmCountry,
        handleAcceptTerms,
        invalidateOverview,
        // poa self-heal
        poaToken,
        setPoaToken,
        poaError,
        poaSubmitted,
        setPoaSubmitted,
        onUploadProofOfAddress,
        // Rain hosted portal remediation (PoA, identity, additional info, ToS)
        rainHosted,
        isUsCardResident,
        // identity restart for Rain's selfie and ID
        onUploadIdentity,
        identityUploadError:
            (rainHostedAction ? rainHostedError : null) ?? (identityRestartAction ? kycFlow.error : null),
        informationActions,
        informationSession,
        setInformationSession,
        informationError,
        startInformationAction,
        refreshInformationToken,
        // card-application sumsub
        sumsubToken,
        handleSumsubComplete,
        handleSumsubClose,
        handleSumsubRefreshToken,
        // misc
        setIsSupportModalOpen,
        onBack,
    }
}
