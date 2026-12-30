'use client'

import { USER } from '@/constants/query.consts'
import { useAuth } from '@/context/authContext'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useSubmissionWindow } from '@/hooks/useSubmissionWindow'
import { API_ERROR_CODES, apiErrorStatus, wireErrorCode } from '@/services/api-error'
import {
    claimDepositAccount,
    DepositClaimReverificationError,
    fetchDepositAccounts,
    orderExtraAccount,
    type DepositAccountsSnapshot,
} from '@/services/deposit-accounts'
import { currentReverificationDestination, featureReverificationPath } from '@/utils/kyc-reverification'
import type { NextAction } from '@/types/capabilities'
import type { GateState } from '@/utils/capability-gate'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
    trackClaimed,
    trackClaimFailed,
    trackClaimStarted,
    trackEndorsementApproved,
    trackEndorsementRequested,
} from './analytics'
import {
    corridorFromRailId,
    corridorsFromRails,
    DEPOSIT_RAIL_ORDER,
    emptyCorridorRecord,
    DEPOSIT_RAILS,
    indexByCorridor,
    isClaimable,
    railIdFor,
} from './rails'
import { applyDepositPreviewGate } from './depositGate'
import { closeRefusedCorridors } from './reportClosures'
import { pixCorridorGate, withPixRoute } from '@/features/pix/pixRoute.utils'
import { holdsSlot } from './resolveScreen'
import { accountOrderKey } from './accountOrder'
import type {
    ClaimableCorridor,
    SwapFrom,
    UnavailableCorridor,
    DepositAccount,
    DepositAccountView,
    DepositCorridor,
    ExtraAccountOffer,
    ExtraAccountPayment,
} from './types'

export const DEPOSIT_ACCOUNTS_QUERY_KEY = ['deposit-accounts'] as const

/**
 * How often the preview is re-read while the provider reviews a corridor.
 *
 * The review takes a few minutes and the user is on a screen watching it, so
 * the answer has to arrive without them doing anything. Slower than the
 * provisioning poll because nothing is being minted — this is somebody else's
 * queue moving, not our own work finishing.
 */
export const ENDORSEMENT_POLL_MS = 15_000

/** how long a provisioning account is given before the screen stops waiting */
export const PROVISIONING_POLL_MS = 5_000
export const MAX_PROVISIONING_POLLS = 24

/** An account that is switched on again is read this often for a minute, then on request. */
export const MAX_SWITCH_ON_POLLS = 12
const NO_PAYMENTS: ExtraAccountPayment[] = []

/** the corridor a claim failed on, so a stale error cannot be shown on another */
export interface DepositClaimError {
    corridor: DepositCorridor
    /** the backend's own English sentence — for Sentry and the analytics event, never for a screen */
    message: string
    /** the wire discriminant the screen picks its localized sentence from */
    code?: string
    /** the residence refusal carries no code, only a 403 */
    status?: number
    /**
     * The backend refused to open an account for this user at all — the
     * server-side rollout gate on the claim route, a missing provider customer,
     * an unserved rail. It is not a failure the user can retry their way out
     * of, so the screen says "not available to you yet" in the gate's own words
     * rather than showing a backend sentence written for us.
     */
    unavailable: boolean
    /** a swap that failed: the account it was to replace */
    swapFrom?: SwapFrom
    /** that account is closed already, so its details stopped working although nothing new opened */
    closedCurrency?: string
}

export interface UseDepositAccountsResult {
    /** the corridors this user has a rail for, in catalogue order */
    corridors: DepositCorridor[]
    accounts: Record<DepositCorridor, DepositAccountView | undefined>
    /**
     * The terms a corridor WOULD carry if the user opened it, by corridor.
     * Only corridors the user can open are here — one they already hold is in
     * `accounts`, with its confirmed terms — so a corridor with no entry is
     * one the claim step can say nothing about.
     */
    claimable: Record<DepositCorridor, ClaimableCorridor | undefined>
    /**
     * Why a corridor is withheld, where the backend says so. A corridor with no
     * entry here and none in `claimable` or `accounts` is one it would not
     * guess about, and the rows keep their gate-derived answer.
     */
    unavailable: Record<DepositCorridor, UnavailableCorridor | undefined>
    /**
     * How many account slots the user has taken, counted the way the backend's
     * cap counts them. Every returned account counts, not one per corridor: a
     * rotation holds the new account and the retiring one at once. The
     * backend's own count where it sends one, without the accounts that are
     * paid for: those stand beside the limit.
     */
    slotsHeld: number
    /** this user's account limit, which support can raise; undefined on an API that does not send it */
    accountLimit?: number
    /** what one more account costs above the free ones; undefined where none can be bought */
    offer?: ExtraAccountOffer
    /** payments for accounts that are unfinished, or came back lately */
    payments: ExtraAccountPayment[]
    /** the capability gate for EACH corridor, asked one rail id at a time */
    gates: Record<DepositCorridor, GateState>
    /** true until both the corridors and the held accounts are known */
    isLoading: boolean
    /** the accounts could not be read — distinct from "you hold none" */
    isError: boolean
    claimingCorridor?: DepositCorridor
    claimError?: DepositClaimError
    clearClaimError: () => void
    /** `confirmedSwap`: the account that the user agreed to close for this one. Never taken from the offer here. */
    claim: (corridor: DepositCorridor, confirmedSwap?: SwapFrom) => void
    /** asks to open, or switch on, an account that costs money: every check runs, and the answer is the charge */
    order: (corridor: DepositCorridor) => void
    refetch: () => void
}

type ClaimAttempt = { corridor: DepositCorridor; confirmedSwap?: SwapFrom; paid?: true }

/**
 * Everything the get-paid flow needs, from the places that own it: which
 * corridors exist for this user and whether they may deposit on each from the
 * capability block, and the accounts they hold from the backend.
 *
 * A provisioning account refetches on a short interval — the provider usually
 * takes under a minute, and the alternative is a user staring at a skeleton
 * that never resolves until they navigate away and back. The interval is
 * capped: past two minutes the provider is not coming back on its own, and an
 * uncapped 5s poll on a phone left open is a battery bill with no answer at
 * the end of it. The corridor reads as timed out then, which is the one state
 * with a retry on it.
 */
export function useDepositAccounts({
    enabled = true,
    onVerificationRequired,
    onPayment,
}: {
    enabled?: boolean
    /**
     * The claim answered that this corridor needs a verification the user has
     * not done yet. The caller starts it; the claim screen stays where it is,
     * so the user comes back to the same corridor.
     */
    onVerificationRequired?: (corridor: DepositCorridor, nextAction?: NextAction) => void
    /** The checks passed, and this account has a payment to make or to follow. */
    onPayment?: (corridor: DepositCorridor) => void
} = {}): UseDepositAccountsResult {
    const { userId } = useAuth()
    const claimOwner = useRef(userId)
    claimOwner.current = userId
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])
    const queryClient = useQueryClient()
    const { gateFor, rails, capabilities, isLoading: capabilitiesLoading } = useCapabilities()
    const { isInWindow: justSubmitted } = useSubmissionWindow()
    const [claimingCorridor, setClaimingCorridor] = useState<DepositCorridor | undefined>()
    const [claimError, setClaimError] = useState<DepositClaimError | undefined>()

    // answers that still said "provisioning", counted per account since the last
    // one that did not — each account's own budget, and what ends its wait. One
    // shared counter made the budgets contagious: an account that started
    // waiting late inherited whatever an older one had already spent, and
    // claiming a second corridor handed the first one a fresh wait it had not
    // earned.
    const [provisioningPolls, setProvisioningPolls] = useState<Record<string, number>>({})

    // answers in a row that still said a payment has no result
    const [unsettledPolls, setUnsettledPolls] = useState(0)

    const query = useQuery({
        queryKey: [...DEPOSIT_ACCOUNTS_QUERY_KEY, userId],
        enabled: !!userId && enabled,
        queryFn: fetchDepositAccounts,
        refetchInterval: (q) => {
            if (hasAccountStillWaiting(q.state.data?.accounts, provisioningPolls)) return PROVISIONING_POLL_MS
            if (
                q.state.data?.claimable.some(
                    (terms) =>
                        terms.paused?.switchingOn && (provisioningPolls[switchKey(terms)] ?? 0) < MAX_SWITCH_ON_POLLS
                )
            )
                return PROVISIONING_POLL_MS
            if (hasMovingPayment(q.state.data))
                return unsettledPolls < MAX_PROVISIONING_POLLS ? PROVISIONING_POLL_MS : ENDORSEMENT_POLL_MS
            // A corridor whose review is under way resolves on its own, and the
            // screen is waiting on exactly this read to continue into the claim.
            // The same holds for the user's own review of a rail (`review-pending`):
            // its wait drawer says the page updates by itself.
            const unavailable = q.state.data?.unavailable ?? []
            // An address with Sumsub resolves on its own too, and just after the SDK
            // closes the backend may not have heard of it yet (TASK-24662).
            const reviewUnderWay =
                (q.state.data?.claimable ?? []).some((corridor) => corridor.blockedBy === 'endorsement-pending') ||
                unavailable.some(
                    (corridor) =>
                        corridor.cause === 'review-pending' ||
                        corridor.cause === 'setup-pending' ||
                        corridor.cause === 'address-in-review'
                ) ||
                (justSubmitted && unavailable.some((corridor) => corridor.cause === 'address-required'))
            return reviewUnderWay ? ENDORSEMENT_POLL_MS : false
        },
    })

    const { dataUpdatedAt } = query
    useEffect(() => {
        if (!dataUpdatedAt) return
        const unsettled = hasMovingPayment(query.data)
        setUnsettledPolls((polls) => (unsettled ? polls + 1 : 0))
        setProvisioningPolls((polls) => {
            const next: Record<string, number> = {}
            for (const account of query.data?.accounts ?? []) {
                // an account that stopped provisioning keeps no count, so a
                // later wait on it starts from its own zero
                if (account.status === 'provisioning') next[account.id] = (polls[account.id] ?? 0) + 1
            }
            for (const terms of query.data?.claimable ?? []) {
                if (terms.paused?.switchingOn) {
                    const key = switchKey(terms)
                    next[key] = (polls[key] ?? 0) + 1
                }
            }
            return next
        })
        // one bump per answer from the server, not per render
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dataUpdatedAt])

    const claim = useMutation({
        // the swap travels with the attempt: a list read between two tries must not add an account to close
        mutationFn: ({ corridor, confirmedSwap, paid }: ClaimAttempt) =>
            paid ? orderExtraAccount(corridor) : claimDepositAccount(corridor, confirmedSwap?.id),
        onMutate: ({ corridor, confirmedSwap }: ClaimAttempt) => {
            // a fresh attempt owns the error slot: the previous corridor's
            // failure must not sit on this screen while this one is in flight
            setClaimError(undefined)
            setClaimingCorridor(corridor)
            // An idempotent retry keeps the account id, so reset only this corridor's budget.
            setProvisioningPolls((polls) => {
                const next = { ...polls }
                for (const account of query.data?.accounts ?? []) {
                    if (corridorFromRailId(account.railId) === corridor) delete next[account.id]
                }
                return next
            })
            trackClaimStarted(corridor)
            return {
                userId,
                returnTo: currentReverificationDestination(),
                swapFrom: confirmedSwap,
            }
        },
        onSuccess: (result, { corridor }, context) => {
            if (result.outcome === 'opened') trackClaimed(corridor, DEPOSIT_RAILS[corridor].currency)
            if (result.outcome === 'endorsement_pending') trackEndorsementRequested(corridor)
            if (result.payment && context?.userId === claimOwner.current) {
                // the payment step starts from this answer, so it does not ask again
                queryClient.setQueryData(accountOrderKey(userId, corridor), result)
                onPayment?.(corridor)
            }
            if (result.outcome === 'verification_required' && context?.userId === claimOwner.current) {
                if (result.nextAction?.kind === 'restart-identity') {
                    // the API's schema still lists `hosted-identity`, which this build no longer handles
                    onVerificationRequired?.(corridor, { ...result.nextAction, kind: result.nextAction.kind })
                } else {
                    onVerificationRequired?.(corridor)
                }
            }
        },
        onError: (error: Error, { corridor }, context) => {
            if (
                typeof DepositClaimReverificationError === 'function' &&
                error instanceof DepositClaimReverificationError
            ) {
                if (mounted.current && context && context.userId === claimOwner.current) {
                    window.location.assign(featureReverificationPath(error.reverification.entry, context.returnTo))
                }
                return
            }
            setClaimError({
                corridor,
                message: error.message,
                code: wireErrorCode(error),
                status: apiErrorStatus(error),
                unavailable: isNotAvailableYet(error),
                swapFrom: context?.swapFrom,
            })
            trackClaimFailed(corridor, error.message)
        },
        onSettled: async (result) => {
            // The claim can see a newer rail state than the cached capability.
            // Refresh it too so the existing Bridge terms action can surface.
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY }),
                ...(result?.outcome === 'endorsement_pending'
                    ? [queryClient.invalidateQueries({ queryKey: [USER] })]
                    : []),
            ])
            setClaimingCorridor(undefined)
        },
    })

    /**
     * The accounts the user holds, by corridor. A corridor with no account is
     * the normal case: only Bridge corridors are standing accounts, and one
     * that has never been claimed has nothing to return either.
     *
     * One corridor can carry several accounts during a provider rotation: the
     * new one and the retiring predecessor it replaces. `isPrimary` names the
     * details a NEW payer should be given, so it decides — response order must
     * not, or a rotation can put retired details in a payroll form.
     */
    const accounts = useMemo((): Record<DepositCorridor, DepositAccountView | undefined> => {
        const byCorridor = emptyCorridorRecord<DepositAccountView>()
        for (const account of query.data?.accounts ?? []) {
            const corridor = corridorFromRailId(account.railId)
            if (!corridor) continue
            // The wait is over and the provider never answered. The status
            // stays `provisioning`, because that is still what the backend
            // says; `timedOut` is the client's own answer, and the only state
            // the details screen offers a retry on — a skeleton that stopped
            // refreshing offers nothing.
            const resolved =
                account.status === 'provisioning' && (provisioningPolls[account.id] ?? 0) >= MAX_PROVISIONING_POLLS
                    ? { ...account, timedOut: true as const }
                    : account
            byCorridor[corridor] = preferred(byCorridor[corridor], resolved)
        }
        return byCorridor
    }, [query.data, provisioningPolls])

    const slotsHeld = useMemo(() => {
        const holding = (query.data?.accounts ?? []).filter(holdsSlot)
        // the API counts paid accounts too, and only the free ones count against the limit
        const paid = holding.filter((account) => account.paid).length
        return (query.data?.accountsHeld ?? holding.length) - paid
    }, [query.data])

    const offeredClaimable = useMemo(
        () =>
            indexByCorridor(
                query.data?.claimable.map((terms) =>
                    terms.paused?.switchingOn && (provisioningPolls[switchKey(terms)] ?? 0) >= MAX_SWITCH_ON_POLLS
                        ? { ...terms, switchOnTimedOut: true as const }
                        : terms
                )
            ),
        [query.data, provisioningPolls]
    )

    /**
     * Why a corridor is NOT on offer, straight from the backend. It replaces
     * the app's own guess at the same question: the capability gate answers
     * `needs-identity` for a corridor whose rail it cannot read as well as for
     * a user who has not verified, and the two need opposite screens.
     *
     * A corridor in none of the three lists is one the backend would not guess
     * about — the provider read failed — so it is absent here too and the rows
     * keep the gate's own answer.
     */
    const withheldUnavailable = useMemo(() => indexByCorridor(query.data?.unavailable), [query.data])

    const { claimable, unavailable } = useMemo(
        () =>
            closeRefusedCorridors(
                capabilities.features && withPixRoute(capabilities.features, capabilities.routes),
                rails,
                {
                    accounts,
                    claimable: offeredClaimable,
                    unavailable: withheldUnavailable,
                }
            ),
        [capabilities.features, capabilities.routes, rails, accounts, offeredClaimable, withheldUnavailable]
    )

    const { gates, staleReviewAction } = useMemo(() => {
        const gates = {} as Record<DepositCorridor, GateState>
        let staleReviewAction = false
        for (const corridor of DEPOSIT_RAIL_ORDER) {
            const gate = gateFor('deposit', { railId: railIdFor(corridor) })
            const cause = unavailable[corridor]?.cause
            const effectiveGate = applyDepositPreviewGate(gate, cause)
            if (effectiveGate !== gate && cause === 'review-action') staleReviewAction = true
            gates[corridor] = effectiveGate
        }
        // Pix is the route's, whichever provider serves it: a resident of Brazil has no local rail for it
        gates.PIX_BR = pixCorridorGate(gates.PIX_BR, capabilities.features, capabilities.routes)
        return { gates, staleReviewAction }
    }, [gateFor, unavailable, capabilities.features, capabilities.routes])

    useEffect(() => {
        // A withheld corridor cannot be tapped through to a claim. Fetch its
        // missing action even when the user never presses the claim button.
        if (enabled && userId && staleReviewAction) void queryClient.invalidateQueries({ queryKey: [USER] })
    }, [enabled, queryClient, staleReviewAction, userId])

    /**
     * The rows this user gets: their own rails, plus any corridor they already
     * hold an account on, plus any the backend says they could open. A rail
     * that leaves the catalogue takes the capability with it and leaves the
     * account standing, and an account a payer may still be sending money to
     * has to stay readable.
     *
     * The third group is the one that is not a rail. A corridor whose gate is a
     * provider review has no rail until the review passes, and the tap on the
     * row is what asks for the review — so waiting for the rail before showing
     * the row is a corridor nobody can ever reach. That is what dropped the
     * Colombian row and sent the country pick to the waitlist.
     *
     * A withheld corridor is the fourth group, and it is here for the same
     * reason: the backend named it, so it gets a row that says it is not
     * available. It may have no rail — being withheld is often why — and the
     * hub no longer keeps a catalogue fallback that would have carried it.
     */
    const corridors = useMemo(
        () =>
            !enabled
                ? []
                : corridorsFromRails(
                      rails,
                      DEPOSIT_RAIL_ORDER.filter(
                          (corridor) => accounts[corridor] || claimable[corridor] || unavailable[corridor]
                      )
                  ).filter(
                      (corridor) =>
                          !query.data ||
                          accounts[corridor] ||
                          !isClaimable(DEPOSIT_RAILS[corridor]) ||
                          gateFor('deposit', { railId: railIdFor(corridor) }).kind !== 'ready' ||
                          claimable[corridor] ||
                          unavailable[corridor]
                  ),
        [enabled, rails, accounts, query.data, gateFor, claimable, unavailable]
    )

    // A review that has come back is worth one event, on the transition alone:
    // the preview repeats the same answer on every poll afterwards.
    const pendingReviews = useRef<Set<DepositCorridor>>(new Set())
    useEffect(() => {
        const waiting = pendingReviews.current
        for (const corridor of DEPOSIT_RAIL_ORDER) {
            const blocked = claimable[corridor]?.blockedBy === 'endorsement-pending'
            if (blocked) waiting.add(corridor)
            // Only a corridor the preview still offers: one that vanished says
            // nothing about the review, and a failed read must not read as news.
            else if (claimable[corridor] && waiting.delete(corridor)) trackEndorsementApproved(corridor)
        }
    }, [claimable])

    const doClaim = useCallback(
        (corridor: DepositCorridor, confirmedSwap?: SwapFrom) => claim.mutate({ corridor, confirmedSwap }),
        [claim]
    )
    const order = useCallback((corridor: DepositCorridor) => claim.mutate({ corridor, paid: true }), [claim])
    const clearClaimError = useCallback(() => setClaimError(undefined), [])

    return {
        corridors,
        accounts,
        claimable,
        unavailable,
        slotsHeld,
        accountLimit: query.data?.accountLimit,
        offer: query.data?.extraAccounts?.offer,
        payments: query.data?.extraAccounts?.payments ?? NO_PAYMENTS,
        gates,
        // a flow that is not asking for accounts is never waiting for them
        isLoading: enabled && (!userId || query.isLoading || capabilitiesLoading),
        isError: query.isError,
        claimingCorridor,
        claimError: withClosedSwap(claimError, query.data),
        clearClaimError,
        claim: doClaim,
        order,
        refetch: () => {
            // an explicit retry is the user saying to wait again, on every
            // account that is still waiting, and clears any stale claim failure
            setClaimError(undefined)
            setProvisioningPolls({})
            setUnsettledPolls(0)
            void query.refetch()
        },
    }
}

/**
 * A failed swap can have closed the old account already. The read after the failure says so: the account is not
 * listed any more, and nothing unlisted takes a slot. While the close has no answer yet, the API hides the
 * account and still counts it, so it may be open.
 */
function withClosedSwap(
    error: DepositClaimError | undefined,
    read: DepositAccountsSnapshot | undefined
): DepositClaimError | undefined {
    const { swapFrom } = error ?? {}
    if (!error || !swapFrom || !read || read.accounts.some((account) => account.id === swapFrom.id)) return error
    if (read.accountsHeld !== read.accounts.filter(holdsSlot).length) return error
    return { ...error, closedCurrency: swapFrom.currency }
}

/** is any account still provisioning AND still inside its own budget? */
/**
 * A refusal to open an account at all, rather than a failed attempt.
 *
 * The claim route carries a server-side rollout gate, and a user outside the
 * rollout is refused there whatever the client-side flag says. It answers 403
 * with `DEPOSIT_ACCOUNTS_NOT_AVAILABLE`; 404 is the same shape of answer from
 * the checks beside it (no provider customer, no rail for this corridor).
 * Neither is worth a retry, and neither should reach a user as the backend's
 * own sentence.
 *
 * The code is read as well as the status, so a 403 the gate did not write —
 * an expired session, say — is not relabelled as "not available to you yet".
 */
function isNotAvailableYet(error: unknown): boolean {
    if (wireErrorCode(error) === API_ERROR_CODES.DEPOSIT_ACCOUNTS_NOT_AVAILABLE) return true
    return apiErrorStatus(error) === 404
}

/** The preview names a paused account by rail and the start of this pause. */
const switchKey = ({ railId, paused }: ClaimableCorridor) => `${railId}:${paused?.since}`

/** money for an account is on its way, or arrived and the account is being opened */
function hasMovingPayment(read: DepositAccountsSnapshot | undefined): boolean {
    return !!read?.extraAccounts?.payments.some(({ status }) => status === 'confirming' || status === 'opening')
}

function hasAccountStillWaiting(accounts: DepositAccount[] | undefined, polls: Record<string, number>): boolean {
    return (accounts ?? []).some(
        (account) => account.status === 'provisioning' && (polls[account.id] ?? 0) < MAX_PROVISIONING_POLLS
    )
}

/**
 * Which of two accounts on one corridor the screens should show.
 *
 * The primary wins outright. With no primary among them — a state the contract
 * allows and the backend should not produce — the one that is not retiring
 * wins, and only then does arrival order decide, so the worst case is
 * arbitrary rather than wrong.
 */
export function preferred(current: DepositAccountView | undefined, next: DepositAccountView): DepositAccountView {
    if (!current) return next
    if (next.isPrimary !== current.isPrimary) return next.isPrimary ? next : current
    const retiring = (account: DepositAccountView) => account.status === 'retiring'
    if (retiring(current) !== retiring(next)) return retiring(current) ? next : current
    return current
}
