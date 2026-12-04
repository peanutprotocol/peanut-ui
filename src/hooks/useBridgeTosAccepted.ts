/**
 * Short-lived per-user client marker that Bridge has confirmed a terms signature
 * (`confirmBridgeTos` returned `{ accepted: true }`), while `GET /users/me` may
 * still report `action_required` with an `accept-tos` action until Bridge's
 * webhook updates the feature report.
 *
 * Without this, dismissing the "Terms sent — No need to accept again" modal on
 * `/verified` leaves the bank row reading "Action needed", and the next tap opens
 * the terms prompt a second time. Scoped to one userId and auto-expiring so it
 * never leaks across accounts or hides a later terms ask (e.g. SEPA v2).
 */

import { useSyncExternalStore } from 'react'
import { entryAction } from '@/features/kyc-features/report'
import type { FeatureReport, FeatureReportEntry, NextAction } from '@/types/capabilities'

export const BRIDGE_TOS_ACCEPTED_WINDOW_MS = 2 * 60_000

interface AcceptedRecord {
    userId: string
    expiresAt: number
}

let accepted: AcceptedRecord | null = null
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

export function markBridgeTosAccepted(userId: string | null | undefined): void {
    if (!userId) return
    clearTimer()
    accepted = { userId, expiresAt: Date.now() + BRIDGE_TOS_ACCEPTED_WINDOW_MS }
    expiryTimer = setTimeout(() => {
        accepted = null
        expiryTimer = null
        notify()
    }, BRIDGE_TOS_ACCEPTED_WINDOW_MS)
    notify()
}

export function clearBridgeTosAccepted(userId?: string | null): void {
    if (!accepted) return
    if (userId && accepted.userId !== userId) return
    clearTimer()
    accepted = null
    notify()
}

function subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => {
        listeners.delete(fn)
    }
}

function getSnapshot(): AcceptedRecord | null {
    if (accepted && Date.now() >= accepted.expiresAt) {
        clearTimer()
        accepted = null
    }
    return accepted
}

function getServerSnapshot(): AcceptedRecord | null {
    return null
}

export function useBridgeTosAccepted(userId: string | null | undefined): boolean {
    const record = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
    return !!userId && record?.userId === userId
}

const isAcceptTosEntry = (entry: FeatureReportEntry, nextActions: readonly NextAction[] | undefined): boolean =>
    entry.state === 'action_required' && entryAction(entry, nextActions ?? [])?.kind === 'accept-tos'

/**
 * Projects a recently confirmed Bridge terms signature onto the feature report:
 * only entries still asking for `accept-tos` move to `setting_up` ("Getting ready").
 * Every other bank step (proof of address, postal correction, hosted check) stays intact.
 */
export function applyBridgeTosAccepted(
    report: FeatureReport | undefined,
    nextActions: readonly NextAction[] | undefined,
    tosAccepted: boolean
): FeatureReport | undefined {
    if (!report || !tosAccepted) return report
    let changed = false
    const accounts: Record<string, FeatureReportEntry> = {}
    for (const [currency, entry] of Object.entries(report.bank.accounts)) {
        if (isAcceptTosEntry(entry, nextActions)) {
            accounts[currency] = { ...entry, state: 'setting_up', action: undefined }
            changed = true
        } else {
            accounts[currency] = entry
        }
    }
    const bankAsksTos = isAcceptTosEntry(report.bank, nextActions)
    if (!changed && !bankAsksTos) return report
    return {
        ...report,
        bank: {
            ...report.bank,
            ...(bankAsksTos ? { state: 'setting_up' as const, action: undefined } : {}),
            accounts,
        },
    }
}

export function __resetBridgeTosAcceptedForTests(): void {
    clearTimer()
    accepted = null
    listeners.clear()
}
