'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/components/0_Bruddle/Toast'
import { useAuth } from '@/context/authContext'
import { VERIFY_ACTION } from '@/features/kyc-features/report'
import { useCapabilities } from '@/hooks/useCapabilities'
import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'

const isWaitingOrActionEntry = (entry: FeatureReportEntry | undefined): boolean =>
    !!entry &&
    (entry.state === 'setting_up' ||
        entry.state === 'pending' ||
        (entry.state === 'action_required' && entry.action !== VERIFY_ACTION && entry.action !== 'activate'))

interface AccountSnapshot {
    bankReady: Set<string>
    bankWaiting: Set<string>
    localReady: Set<string>
    localWaiting: Set<string>
}

function snapshotAccounts(report: FeatureReport): AccountSnapshot {
    const bankReady = new Set<string>()
    const bankWaiting = new Set<string>()
    const localReady = new Set<string>()
    const localWaiting = new Set<string>()

    for (const [currency, entry] of Object.entries(report.bank.accounts)) {
        if (entry?.state === 'on') bankReady.add(currency)
        else if (isWaitingOrActionEntry(entry)) bankWaiting.add(currency)
    }
    if (report.bank.state === 'on' && bankReady.size === 0) bankReady.add('BANK')
    else if (isWaitingOrActionEntry(report.bank) && bankWaiting.size === 0) bankWaiting.add('BANK')

    for (const [currency, entry] of Object.entries(report.local.accounts)) {
        if (entry?.state === 'on') localReady.add(currency)
        else if (isWaitingOrActionEntry(entry)) localWaiting.add(currency)
    }

    return { bankReady, bankWaiting, localReady, localWaiting }
}

/**
 * Announces live in-session capability transitions (e.g. when returning from
 * background after a manual Bridge PoA / selfie review finishes) with a
 * non-interactive success toast so the user never misses an account approval.
 */
export function useBankReadyToast(): void {
    const { user, isFetchingUser } = useAuth()
    const userId = user?.user?.userId
    const { capabilities } = useCapabilities()
    const toast = useToast()
    const t = useTranslations('verification')

    const stateRef = useRef<{
        userId: string
        seenWaitingBank: Set<string>
        seenWaitingLocal: Set<string>
        announcedBank: Set<string>
        announcedLocal: Set<string>
    } | null>(null)

    useEffect(() => {
        if (!userId) {
            stateRef.current = null
            return
        }
        const report = capabilities.features
        if (!report) {
            if (stateRef.current && stateRef.current.userId !== userId) stateRef.current = null
            return
        }
        const snap = snapshotAccounts(report)
        if (!stateRef.current || stateRef.current.userId !== userId) {
            if (isFetchingUser) return
            stateRef.current = {
                userId,
                seenWaitingBank: new Set(snap.bankWaiting),
                seenWaitingLocal: new Set(snap.localWaiting),
                announcedBank: new Set(snap.bankReady),
                announcedLocal: new Set(snap.localReady),
            }
            return
        }

        const tracker = stateRef.current
        for (const currency of snap.bankWaiting) tracker.seenWaitingBank.add(currency)
        for (const currency of snap.localWaiting) tracker.seenWaitingLocal.add(currency)

        const newlyReadyBank: string[] = []
        for (const currency of snap.bankReady) {
            if (!tracker.announcedBank.has(currency)) {
                tracker.announcedBank.add(currency)
                if (tracker.seenWaitingBank.size > 0 || tracker.seenWaitingBank.has(currency)) {
                    newlyReadyBank.push(currency)
                }
            }
        }

        const newlyReadyLocal: string[] = []
        for (const currency of snap.localReady) {
            if (!tracker.announcedLocal.has(currency)) {
                tracker.announcedLocal.add(currency)
                if (tracker.seenWaitingLocal.has(currency)) {
                    newlyReadyLocal.push(currency)
                }
            }
        }

        if (newlyReadyBank.length > 0) {
            toast.success?.(t('bankReadyToast'), { id: 'bank-accounts-ready' })
        }
        if (newlyReadyLocal.length > 0) {
            toast.success?.(t('localReadyToast', { currency: newlyReadyLocal[0] }), {
                id: `local-account-ready-${newlyReadyLocal[0]}`,
            })
        }
    }, [userId, isFetchingUser, capabilities.features, toast, t])
}

export function BankReadyToastHost(): null {
    useBankReadyToast()
    return null
}
