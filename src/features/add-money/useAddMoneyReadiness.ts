'use client'

import { useAuth } from '@/context/authContext'
import { applyDepositPreviewGate, narrowDepositGateByFeatureReport } from '@/features/deposit-accounts/depositGate'
import {
    hasCompleteDepositInstructions,
    DEPOSIT_RAIL_ORDER,
    DEPOSIT_RAILS,
    corridorRecord,
    railIdFor,
    corridorFromRailId,
} from '@/features/deposit-accounts/rails'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { useDepositAccountsEnabled } from '@/features/deposit-accounts/useDepositAccountsEnabled'
import {
    findPixRoute,
    pixDepositOffered,
    pixDepositProviderRefused,
    pixResidencePaused,
    pixRouteOpen,
} from '@/features/pix/pixRoute.utils'
import { useResidenceIso2s } from '@/features/deposit-accounts/useResidenceIso2s'
import { residenceAllows } from '@/features/deposit-accounts/residenceGate'
import type { UnavailableCause } from '@/features/deposit-accounts/types'
import { accountEntry, heldAccountWord, offeredStatusWord, type StatusWord } from '@/features/kyc-features/report'
import { applyBridgeTosAccepted, useAcceptedBridgeTosKeys } from '@/hooks/useBridgeTosAccepted'
import { useCapabilities } from '@/hooks/useCapabilities'
import { fetchDepositAccounts } from '@/services/deposit-accounts'
import type { GateState } from '@/utils/capability-gate'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { addMoneyRowStates, arsRowShown, resolveAddMoneyMethods } from './addMoneyMethods'

const WAITING_ACCOUNTS_POLL_MS = 3_000
const WAITING_ACCOUNTS_POLL_MAX_MS = 4 * 60_000

/**
 * Each corridor's deposit gate, narrowed by the feature report (`accountGates`), and the top-up's, which a
 * one-shot identity also needs set up (`topUpGates`). `causeFor` is the deposit-accounts read's reason a
 * corridor is withheld, where the caller reads it.
 */
function useDepositGates(causeFor: (railId: string) => UnavailableCause | undefined) {
    const { user } = useAuth()
    const { gateFor, capabilities } = useCapabilities()
    const accountGates = corridorRecord<GateState>((corridor) => {
        const railId = railIdFor(corridor)
        const gate = applyDepositPreviewGate(gateFor('deposit', { railId }), causeFor(railId))
        return narrowDepositGateByFeatureReport(gate, corridor, capabilities.features)
    })
    const topUpGates = corridorRecord<GateState>((corridor) => {
        const gate = accountGates[corridor]
        if (gate.kind !== 'ready' || user?.identityVerification?.oneShot !== true) return gate
        const rail = DEPOSIT_RAILS[corridor]
        const report = capabilities.features?.[rail.provider === 'manteca' ? 'local' : 'bank']?.accounts[rail.currency]
        return report?.state === 'on' ? gate : { kind: 'needs-enrollment' }
    })
    return { accountGates, topUpGates }
}

// a refusal, or an identity check to start over, is support's or the identity flow's to answer
const arsTopUpOpen = (gate: GateState) =>
    gate.kind !== 'loading' && gate.kind !== 'blocked-rejection' && gate.kind !== 'restart-identity'

/**
 * Do the Add lists lead with the ARS row (`arsRowShown`)? For the bank hub, which then leaves the peso
 * top-up out of its own list (the owner, 25 Nov). The peso top-up is no account, so the deposit-accounts
 * read names no cause for it, and this needs no read of its own.
 */
export function useArsLeadsAddMoney(): boolean {
    const residenceIso2s = useResidenceIso2s()
    const gate = useDepositGates(() => undefined).topUpGates.BANK_TRANSFER_AR
    return arsRowShown({
        arsTopUpOpen: arsTopUpOpen(gate),
        residenceIso2s,
        arsReady: gate.kind === 'ready' && residenceAllows('BANK_TRANSFER_AR', [...residenceIso2s]),
    })
}

/**
 * One owner-scoped read shared by the Home button and drawer, without polling by default. `identityVerified`
 * overrides the user's ID check state where the screen knows it passed (the page after the ID check,
 * before the user is read again). `pollWhileWaiting` opts in to a capped poll while accounts are still
 * being set up (used on `/verified` so newly opened bank accounts become tappable without a reload).
 */
export function useAddMoneyReadiness(
    cryptoReady: boolean,
    readAccounts = true,
    identityVerified?: boolean,
    pollWhileWaiting = false
) {
    const { user, userId } = useAuth()
    const { capabilities, isLoading: capabilitiesLoading } = useCapabilities()
    const acceptedTosKeys = useAcceptedBridgeTosKeys(userId)
    const hasAcceptedTos = acceptedTosKeys.size > 0
    const standingEnabled = useDepositAccountsEnabled()
    const residenceIso2s = useResidenceIso2s()
    const shouldPollRef = useRef(false)
    const pollUntilRef = useRef(Date.now() + WAITING_ACCOUNTS_POLL_MAX_MS)
    useEffect(() => {
        if (hasAcceptedTos) pollUntilRef.current = Date.now() + WAITING_ACCOUNTS_POLL_MAX_MS
    }, [hasAcceptedTos])
    const query = useQuery({
        queryKey: [...DEPOSIT_ACCOUNTS_QUERY_KEY, userId],
        queryFn: fetchDepositAccounts,
        enabled: !!userId && readAccounts && standingEnabled,
        staleTime: 5 * 60 * 1000,
        refetchInterval: pollWhileWaiting
            ? () => (shouldPollRef.current && Date.now() < pollUntilRef.current ? WAITING_ACCOUNTS_POLL_MS : false)
            : false,
    })
    const { accountGates, topUpGates } = useDepositGates(
        (railId) =>
            (standingEnabled && readAccounts ? query.data : undefined)?.unavailable?.find(
                (entry) => entry.railId === railId
            )?.cause
    )
    const accounts = readAccounts && standingEnabled && !query.isError ? (query.data?.accounts ?? []) : []
    const activeAccounts = accounts.flatMap((account) => {
        const corridor = corridorFromRailId(account.railId)
        return corridor &&
            accountGates[corridor].kind === 'ready' &&
            account.status === 'active' &&
            hasCompleteDepositInstructions(corridor, account.instructions)
            ? [DEPOSIT_RAILS[corridor].currency]
            : []
    })
    const readyTopUps = DEPOSIT_RAIL_ORDER.flatMap((corridor) => {
        return topUpGates[corridor].kind === 'ready' ? [DEPOSIT_RAILS[corridor].currency] : []
    })
    const resolvedIdentityVerified = identityVerified ?? user?.identityVerification?.status === 'verified'
    const pixDepositRoute = findPixRoute(capabilities.routes, 'deposit')
    // the Brazil pause by its reason: an outage of the provider keeps Pix, and the Pix page shows it
    const brazilPaused = pixResidencePaused(pixDepositRoute)
    const report = applyBridgeTosAccepted(capabilities.features, capabilities.nextActions, acceptedTosKeys)
    const arsEntry = report ? accountEntry(report, 'local', 'ARS') : undefined
    const brlEntry = report ? accountEntry(report, 'local', 'BRL') : undefined
    // A provider failure/refusal keeps the local row visible as Not approved (never "Getting ready" and never
    // silently hidden), while staying out of usable pickerMethods so it never counts as usable or returning.
    const arsProviderRefused =
        resolvedIdentityVerified &&
        residenceAllows('BANK_TRANSFER_AR', [...residenceIso2s]) &&
        arsEntry?.offered !== false &&
        arsEntry?.action !== 'verify-identity' &&
        (offeredStatusWord(arsEntry) === 'not_approved' || topUpGates.BANK_TRANSFER_AR.kind === 'blocked-rejection')
    const pixProviderRefused =
        resolvedIdentityVerified &&
        !brazilPaused &&
        residenceIso2s.includes('BR') &&
        brlEntry?.offered !== false &&
        brlEntry?.action !== 'verify-identity' &&
        (pixDepositProviderRefused(pixDepositRoute) || offeredStatusWord(brlEntry) === 'not_approved')
    const resolved = resolveAddMoneyMethods({
        cryptoReady,
        standingEnabled,
        brazilPaused,
        residenceIso2s,
        activeAccounts,
        readyTopUps,
        firstPaymentAt: user?.user?.firstPaymentAt,
        pixDepositOffered: pixDepositOffered(pixDepositRoute),
        pixDepositRouteOpen: pixRouteOpen(pixDepositRoute) && pixDepositRoute?.state !== 'paused',
        arsTopUpOpen: arsTopUpOpen(topUpGates.BANK_TRANSFER_AR),
        arsProviderRefused,
        pixProviderRefused,
    })
    // a held account's own status decides its word (spec 7.1, layer 2)
    const held: Partial<Record<string, StatusWord>> = {}
    for (const account of accounts) {
        const corridor = corridorFromRailId(account.railId)
        if (!corridor || !report) continue
        const rail = DEPOSIT_RAILS[corridor]
        const feature = rail.provider === 'manteca' ? 'local' : 'bank'
        held[rail.currency] = heldAccountWord(account.status, accountEntry(report, feature, rail.currency))
    }
    const rawRows = addMoneyRowStates({
        report,
        held,
        identityVerified: resolvedIdentityVerified,
        nextActions: capabilities.nextActions,
    })
    const rows = {
        ...rawRows,
        // A FAILED / provider-refused local rail must never render as "Getting ready".
        ars: arsProviderRefused ? { word: 'not_approved' as const, beforeIdCheck: false } : rawRows.ars,
        pix: pixProviderRefused ? { word: 'not_approved' as const, beforeIdCheck: false } : rawRows.pix,
    }
    shouldPollRef.current =
        hasAcceptedTos ||
        (rows.bank.kind === 'status' && (rows.bank.word === 'getting_ready' || rows.bank.word === 'under_review')) ||
        rows.ars.word === 'getting_ready' ||
        rows.pix.word === 'getting_ready'
    const isLoading = !userId || capabilitiesLoading || (readAccounts && standingEnabled && query.isLoading)
    return {
        ...resolved,
        rows,
        isLoading,
        residenceIso2s,
        brazilPaused,
        standingEnabled,
        topUpGates,
        entry: isLoading || (readAccounts && standingEnabled && query.isError) ? ('picker' as const) : resolved.entry,
    }
}
