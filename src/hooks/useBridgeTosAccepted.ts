/**
 * Short-lived per-user, per-action-key client marker that Bridge has confirmed a
 * terms signature (`confirmBridgeTos` returned `{ accepted: true }`), while
 * `GET /users/me` may still report `action_required` for that exact `accept-tos`
 * action key until Bridge's webhook updates the feature report.
 *
 * Scoped to `(userId, actionKey)` — e.g. `accept-tos` vs `accept-tos:sepa` — so
 * accepting base terms never hides a distinct pending SEPA v2 terms step (or vice
 * versa), and never leaks across accounts.
 */

import { useMemo, useSyncExternalStore } from 'react'
import { entryAction } from '@/features/kyc-features/report'
import type { FeatureReport, FeatureReportEntry, NextAction } from '@/types/capabilities'

// Matches `WAITING_ACCOUNTS_POLL_MAX_MS` in useAddMoneyReadiness so a bank row never
// flips back from "Getting ready" to "Action needed" mid-wait while provisioning polls.
export const BRIDGE_TOS_ACCEPTED_WINDOW_MS = 4 * 60_000

interface AcceptedKeyEntry {
    userId: string
    /** Exact `FeatureReportEntry.action` key (e.g. `accept-tos` vs `accept-tos:sepa`). */
    actionKey: string
    expiresAt: number
}

const EMPTY_ENTRIES: readonly AcceptedKeyEntry[] = []
const EMPTY_SET: ReadonlySet<string> = new Set()

let entries: readonly AcceptedKeyEntry[] = EMPTY_ENTRIES
let expiryTimer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function notify(): void {
    for (const fn of listeners) fn()
}

function clearTimer(): void {
    if (expiryTimer) {
        clearTimeout(expiryTimer)
        expiryTimer = null
    }
}

function reschedule(): void {
    clearTimer()
    if (entries.length === 0) return
    const nextExpiry = Math.min(...entries.map((entry) => entry.expiresAt))
    const delay = Math.max(0, nextExpiry - Date.now())
    expiryTimer = setTimeout(() => {
        pruneExpired()
        notify()
    }, delay)
}

function pruneExpired(): boolean {
    if (entries.length === 0) return false
    const now = Date.now()
    const live = entries.filter((entry) => entry.expiresAt > now)
    if (live.length === entries.length) return false
    entries = live.length > 0 ? live : EMPTY_ENTRIES
    reschedule()
    return true
}

export function markBridgeTosAccepted(userId: string | null | undefined, actionKey: string | null | undefined): void {
    if (!userId || !actionKey) return
    const now = Date.now()
    const next: AcceptedKeyEntry = {
        userId,
        actionKey,
        expiresAt: now + BRIDGE_TOS_ACCEPTED_WINDOW_MS,
    }
    const kept = entries.filter(
        (entry) => entry.expiresAt > now && !(entry.userId === userId && entry.actionKey === actionKey)
    )
    entries = [...kept, next]
    reschedule()
    notify()
}

export function clearBridgeTosAccepted(userId?: string | null, actionKey?: string | null): void {
    if (entries.length === 0) return
    const next = entries.filter((entry) => {
        if (userId && entry.userId !== userId) return true
        if (actionKey && entry.actionKey !== actionKey) return true
        return false
    })
    if (next.length === entries.length) return
    entries = next.length > 0 ? next : EMPTY_ENTRIES
    reschedule()
    notify()
}

function subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => {
        listeners.delete(fn)
    }
}

function getSnapshot(): readonly AcceptedKeyEntry[] {
    pruneExpired()
    return entries
}

function getServerSnapshot(): readonly AcceptedKeyEntry[] {
    return EMPTY_ENTRIES
}

/** Referentially stable set of recently accepted `accept-tos` action keys for `userId`. */
export function useAcceptedBridgeTosKeys(userId: string | null | undefined): ReadonlySet<string> {
    const liveEntries = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
    return useMemo(() => {
        if (!userId || liveEntries.length === 0) return EMPTY_SET
        const keys = new Set<string>()
        for (const entry of liveEntries) {
            if (entry.userId === userId) keys.add(entry.actionKey)
        }
        return keys.size > 0 ? keys : EMPTY_SET
    }, [liveEntries, userId])
}

const isAcceptedTosEntry = (
    entry: FeatureReportEntry,
    nextActions: readonly NextAction[] | undefined,
    acceptedKeys: ReadonlySet<string>
): boolean =>
    entry.state === 'action_required' &&
    !!entry.action &&
    acceptedKeys.has(entry.action) &&
    entryAction(entry, nextActions ?? [])?.kind === 'accept-tos'

/**
 * Projects recently confirmed Bridge terms onto the feature report: only bank
 * entries whose exact `accept-tos` action key was confirmed move to `setting_up`
 * ("Getting ready"). Distinct pending terms variants (e.g. `accept-tos:sepa`
 * after accepting base `accept-tos`) and non-ToS steps stay actionable.
 */
export function applyBridgeTosAccepted(
    report: FeatureReport | undefined,
    nextActions: readonly NextAction[] | undefined,
    acceptedKeys: ReadonlySet<string>
): FeatureReport | undefined {
    if (!report || acceptedKeys.size === 0) return report
    let changed = false
    const accounts: Record<string, FeatureReportEntry> = {}
    let remainingActionEntry: FeatureReportEntry | undefined
    for (const [currency, entry] of Object.entries(report.bank.accounts)) {
        if (isAcceptedTosEntry(entry, nextActions, acceptedKeys)) {
            accounts[currency] = { ...entry, state: 'setting_up', action: undefined }
            changed = true
        } else {
            accounts[currency] = entry
            if (!remainingActionEntry && entry.state === 'action_required') remainingActionEntry = entry
        }
    }
    const bankAsksAcceptedTos = isAcceptedTosEntry(report.bank, nextActions, acceptedKeys)
    if (!changed && !bankAsksAcceptedTos) return report
    const bankUpdate = bankAsksAcceptedTos
        ? remainingActionEntry
            ? { state: 'action_required' as const, action: remainingActionEntry.action }
            : { state: 'setting_up' as const, action: undefined }
        : {}
    return {
        ...report,
        bank: {
            ...report.bank,
            ...bankUpdate,
            accounts,
        },
    }
}

export function __resetBridgeTosAcceptedForTests(): void {
    clearTimer()
    entries = EMPTY_ENTRIES
    listeners.clear()
}
