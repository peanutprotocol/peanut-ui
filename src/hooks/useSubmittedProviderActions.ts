/**
 * Short-lived per-user, per-action-key client marker that a Sumsub provider
 * document/action (`sumsub:*`, `supplement:*`, or a self-heal resubmit) was
 * just submitted in the SDK, while `GET /users/me` may still report
 * `action_required` for a few seconds until Sumsub's webhook updates the
 * feature report.
 *
 * Scoped to `(userId, actionKey)` so one submitted document never masks an
 * unrelated step or leaks across accounts, and automatically cleared as soon
 * as a fresh `GET /users/me` confirms the backend moved past that `actionKey`
 * (so a fast rejection that re-opens the same `actionKey` surfaces immediately).
 */

import { useMemo, useSyncExternalStore } from 'react'
import { ACTIVATE_ACTION, entryAction, VERIFY_ACTION } from '@/features/kyc-features/report'
import type { FeatureReport, FeatureReportEntry, NextAction } from '@/types/capabilities'

export const SUBMITTED_PROVIDER_ACTION_WINDOW_MS = 2 * 60_000

export const providerResubmitMarker = (provider: 'BRIDGE' | 'MANTECA'): string => `provider:${provider}`

interface SubmittedKeyEntry {
    userId: string
    actionKey: string
    expiresAt: number
}

const EMPTY_ENTRIES: readonly SubmittedKeyEntry[] = []
const EMPTY_SET: ReadonlySet<string> = new Set()

let entries: readonly SubmittedKeyEntry[] = EMPTY_ENTRIES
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

export function markProviderActionSubmitted(
    userId: string | null | undefined,
    actionKey: string | null | undefined
): void {
    if (!userId || !actionKey || actionKey === VERIFY_ACTION || actionKey === ACTIVATE_ACTION) return
    const now = Date.now()
    const next: SubmittedKeyEntry = {
        userId,
        actionKey,
        expiresAt: now + SUBMITTED_PROVIDER_ACTION_WINDOW_MS,
    }
    const kept = entries.filter(
        (entry) => entry.expiresAt > now && !(entry.userId === userId && entry.actionKey === actionKey)
    )
    entries = [...kept, next]
    reschedule()
    notify()
}

export function clearProviderActionSubmitted(userId?: string | null, actionKey?: string | null): void {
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

function rawActionRequiredKeys(
    report: FeatureReport,
    nextActions: readonly NextAction[] | undefined
): ReadonlySet<string> {
    const keys = new Set<string>()
    const bankEntries = [report.bank, ...Object.values(report.bank.accounts)]
    const localEntries = [report.local, ...Object.values(report.local.accounts)]
    for (const entry of [...bankEntries, ...localEntries, report.card]) {
        if (entry?.state === 'action_required' && entry.action) keys.add(entry.action)
    }
    if (
        bankEntries.some(
            (entry) =>
                entry?.state === 'action_required' &&
                (!entry.action || entryAction(entry, nextActions ?? [])?.kind === 'sumsub')
        )
    ) {
        keys.add(providerResubmitMarker('BRIDGE'))
    }
    if (
        localEntries.some(
            (entry) =>
                entry?.state === 'action_required' &&
                (!entry.action || entryAction(entry, nextActions ?? [])?.kind === 'sumsub')
        )
    ) {
        keys.add(providerResubmitMarker('MANTECA'))
    }
    return keys
}

/**
 * Drops optimistic markers once a fresh raw `FeatureReport` confirms the
 * backend has already moved past `action_required` for that `actionKey`.
 */
export function reconcileSubmittedProviderActions(
    userId: string | null | undefined,
    rawReport: FeatureReport | undefined,
    nextActions?: readonly NextAction[]
): void {
    if (!userId || !rawReport || entries.length === 0) return
    const stillAsking = rawActionRequiredKeys(rawReport, nextActions)
    const next = entries.filter((entry) => entry.userId !== userId || stillAsking.has(entry.actionKey))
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

function getSnapshot(): readonly SubmittedKeyEntry[] {
    pruneExpired()
    return entries
}

function getServerSnapshot(): readonly SubmittedKeyEntry[] {
    return EMPTY_ENTRIES
}

export function getSubmittedProviderActionKeys(userId: string | null | undefined): ReadonlySet<string> {
    pruneExpired()
    if (!userId || entries.length === 0) return EMPTY_SET
    const keys = new Set<string>()
    for (const entry of entries) {
        if (entry.userId === userId) keys.add(entry.actionKey)
    }
    return keys.size > 0 ? keys : EMPTY_SET
}

export function useSubmittedProviderActionKeys(userId: string | null | undefined): ReadonlySet<string> {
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

function isSubmittedEntry(
    entry: FeatureReportEntry,
    nextActions: readonly NextAction[] | undefined,
    submittedKeys: ReadonlySet<string>,
    providerFallback?: 'BRIDGE' | 'MANTECA'
): boolean {
    if (entry.state !== 'action_required') return false
    if (entry.action === VERIFY_ACTION || entry.action === ACTIVATE_ACTION) return false
    const action = entryAction(entry, nextActions ?? [])
    if (
        action?.kind === 'accept-tos' ||
        action?.kind === 'provide-email' ||
        action?.kind === 'contact-support' ||
        action?.kind === 'restart-identity'
    ) {
        return false
    }
    if (entry.action && submittedKeys.has(entry.action)) return true
    if (providerFallback && submittedKeys.has(providerResubmitMarker(providerFallback))) {
        return !entry.action || action?.kind === 'sumsub'
    }
    return false
}

const toInReview = (entry: FeatureReportEntry): FeatureReportEntry => ({
    ...entry,
    state: 'setting_up',
    inReview: true,
    action: undefined,
})

function projectGroup(
    group: FeatureReport['bank'],
    nextActions: readonly NextAction[] | undefined,
    submittedKeys: ReadonlySet<string>,
    providerFallback: 'BRIDGE' | 'MANTECA'
): { next: FeatureReport['bank']; changed: boolean } {
    let changed = false
    const accounts: Record<string, FeatureReportEntry> = {}
    let remainingAction: FeatureReportEntry | undefined
    for (const [currency, entry] of Object.entries(group.accounts)) {
        if (isSubmittedEntry(entry, nextActions, submittedKeys, providerFallback)) {
            accounts[currency] = toInReview(entry)
            changed = true
        } else {
            accounts[currency] = entry
            if (!remainingAction && entry.state === 'action_required') remainingAction = entry
        }
    }
    const groupSubmitted = isSubmittedEntry(group, nextActions, submittedKeys, providerFallback)
    if (!changed && !groupSubmitted) return { next: group, changed: false }
    const groupUpdate = groupSubmitted
        ? remainingAction
            ? { state: 'action_required' as const, action: remainingAction.action }
            : { state: 'setting_up' as const, inReview: true, action: undefined }
        : {}
    return {
        next: {
            ...group,
            ...groupUpdate,
            accounts,
        },
        changed: true,
    }
}

/**
 * Projects recently submitted Sumsub provider actions onto `FeatureReport` as
 * `setting_up` + `inReview: true` ("Under review") until `/users/me` catches up.
 */
export function applySubmittedProviderActions(
    report: FeatureReport | undefined,
    nextActions: readonly NextAction[] | undefined,
    submittedKeys: ReadonlySet<string>
): FeatureReport | undefined {
    if (!report || submittedKeys.size === 0) return report
    const bank = projectGroup(report.bank, nextActions, submittedKeys, 'BRIDGE')
    const local = projectGroup(report.local, nextActions, submittedKeys, 'MANTECA')
    const cardChanged = isSubmittedEntry(report.card, nextActions, submittedKeys)
    if (!bank.changed && !local.changed && !cardChanged) return report
    return {
        ...report,
        ...(bank.changed ? { bank: bank.next } : {}),
        ...(local.changed ? { local: local.next } : {}),
        ...(cardChanged ? { card: toInReview(report.card) } : {}),
    }
}

export function __resetSubmittedProviderActionsForTests(): void {
    clearTimer()
    entries = EMPTY_ENTRIES
    listeners.clear()
}
