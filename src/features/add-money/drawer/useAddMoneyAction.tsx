'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@/context/authContext'
import { useAddMoneyReadiness } from '@/features/add-money/useAddMoneyReadiness'
import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'
import { AddMoneyDrawer } from './AddMoneyDrawer'
import { addMoneyGapUsd, drawerBankPlan } from './addMoneyDrawerPlan'
import {
    captureAddMoneyCameBackFunded,
    captureAddMoneyDrawerClosed,
    type AddMoneyDrawerView,
    type DrawerMethod,
    type AddMoneyPlace,
} from './drawerAnalytics'

/**
 * "Add $X" for a place outside the card (TASK-25467): the gap to the place's target, the drawer
 * opened on the choice of methods, and the "on its way" note after a bank transfer. The place keeps
 * its own error and button; once the balance covers the target the drawer closes and the place's
 * button turns on. Nothing here ever submits a payment.
 */
export function useAddMoneyAction({
    place,
    targetUsd,
    spendableUsd,
    balanceSettled,
    step,
    urlState,
    nested = false,
    method,
}: {
    place: AddMoneyPlace
    /** true when rendered inside another Drawer (vaul NestedRoot contract) */
    nested?: boolean
    /** the method the place picked (the gate opens on crypto); without one the drawer opens on the choice */
    method?: DrawerMethod
    /**
     * The place's URL state as its form holds it now (Send: `{ amount }`). Where a bank page or /verify
     * sends the user back to is the URL as that route opens, with these values on top: nuqs may not have
     * written the last edit yet. Never personal data: it lands in the URL.
     */
    urlState: Record<string, string | undefined>
    /**
     * The step's identity, from what its route already holds (Send: recipient and amount): a transfer
     * sent for one step is not shown on another. Never personal data beyond the route.
     */
    step: string
    /** the spendable balance the place needs, in dollars */
    targetUsd: number
    /** the place's spendable balance in dollars; undefined while it loads */
    spendableUsd: number | undefined
    /**
     * Both balance reads are idle (useWallet's `isSpendableBalanceSettled`). The gap follows the live
     * balance the place's gate uses; "funded" waits for this, so a mid-move skew never closes the
     * drawer, drops the transfer note or records a funded event.
     */
    balanceSettled: boolean
}) {
    const readiness = useAddMoneyReadiness(false)
    const { user } = useAuth()
    const userId = user?.user?.userId
    const plan = drawerBankPlan({ ...readiness, identityStatus: user?.identityVerification?.status })
    const gapUsd = addMoneyGapUsd(targetUsd, spendableUsd)
    const urlStateRef = useRef(urlState)
    urlStateRef.current = urlState
    const returnTo = useCallback(() => {
        const query = new URLSearchParams(window.location.search)
        for (const [key, value] of Object.entries(urlStateRef.current)) {
            if (value) query.set(key, value)
            else query.delete(key)
        }
        const search = query.toString()
        return window.location.pathname + (search ? `?${search}` : '')
    }, [])
    const funded = gapUsd === 0 && balanceSettled

    // one drawer per opening (`n` remounts it), kept mounted closed through vaul's exit animation
    const [n, setN] = useState(0)
    const [open, setOpen] = useState(false)
    const shown = useRef<{ method: DrawerMethod | null; view: AddMoneyDrawerView } | null>(null)
    const onShow = useCallback((method: DrawerMethod | null, view: AddMoneyDrawerView) => {
        shown.current = { method, view }
    }, [])
    const dismiss = useCallback(() => {
        if (shown.current) captureAddMoneyDrawerClosed(place, shown.current.method, shown.current.view)
        setOpen(false)
    }, [place])

    // Before/after: the target the user tapped "Add $X" for, kept in session storage so a user who
    // funds on a bank page and comes back counts too. The tapped target, not the live one: an amount
    // lowered after the tap is not money added.
    const shortKey = `${place}_add_money_short_v1:${userId ?? ''}`
    // Tracks whether the balance was short when the drawer opened (e.g. tapping Add money on an
    // older declined receipt after already topping up, or while the balance is still loading): a
    // drawer that opens already covered stays open and does not emit a false "came back funded".
    const openShortStateRef = useRef<'unknown' | 'short' | 'covered'>('short')
    const openAddMoney = () => {
        if (gapUsd === undefined) {
            openShortStateRef.current = 'unknown'
        } else if (gapUsd > 0) {
            openShortStateRef.current = 'short'
            writeStoredValue(shortKey, String(targetUsd), 'sessionStorage')
        } else {
            openShortStateRef.current = 'covered'
        }
        shown.current = null
        setN((last) => last + 1)
        setOpen(true)
    }
    useEffect(() => {
        if (!open || openShortStateRef.current !== 'unknown' || !balanceSettled || gapUsd === undefined) return
        if (gapUsd > 0) {
            openShortStateRef.current = 'short'
            writeStoredValue(shortKey, String(targetUsd), 'sessionStorage')
        } else {
            openShortStateRef.current = 'covered'
        }
    }, [open, balanceSettled, gapUsd, shortKey, targetUsd])
    useEffect(() => {
        const tapped = Number(readStoredValue(shortKey, 'sessionStorage'))
        if (!tapped || !balanceSettled || addMoneyGapUsd(tapped, spendableUsd) !== 0) return
        removeStoredValue(shortKey, 'sessionStorage')
        captureAddMoneyCameBackFunded(place, open, shown.current?.method ?? null)
    }, [shortKey, spendableUsd, balanceSettled, place, open])

    // funded with the drawer open: back to the step, whose own button is now on
    useEffect(() => {
        if (funded && open && openShortStateRef.current === 'short') setOpen(false)
    }, [funded, open])

    // "I've sent the transfer": back to the step with the transfer named on it until the balance covers
    // the target. No backend call and no push outside the card (Kush, TASK-25467 decision 2). Session
    // storage keeps it for the app session, like the card's hold (Kush, 2026-11-27): it survives a
    // refresh and coming back to the same step, and a changed step or a funded one drops it.
    const sentKey = `${place}_add_money_bank_sent_v1:${userId ?? ''}`
    const [bankSent, setBankSent] = useState<{ usd: number | null }>()
    const onBankSent = (inDollars: boolean) => {
        dismiss()
        if (!gapUsd) return
        const next = { usd: inDollars ? gapUsd : null }
        setBankSent(next)
        writeStoredValue(sentKey, JSON.stringify({ step, ...next }), 'sessionStorage')
    }
    const hasTarget = targetUsd > 0
    useEffect(() => {
        if (!hasTarget) {
            // no amount yet (a refresh still loading it): nothing to show, and nothing says the transfer is over
            setBankSent(undefined)
            return
        }
        let stored: { step?: string; usd?: number | null } | null = null
        try {
            stored = JSON.parse(readStoredValue(sentKey, 'sessionStorage') ?? 'null')
        } catch {
            // a broken entry is no transfer
        }
        if (stored && stored.step === step && !funded) {
            setBankSent({ usd: stored.usd ?? null })
            return
        }
        setBankSent(undefined)
        if (stored) removeStoredValue(sentKey, 'sessionStorage')
    }, [sentKey, step, funded, hasTarget])

    const drawer =
        n > 0 ? (
            <AddMoneyDrawer
                key={n}
                nested={nested}
                open={open}
                method={method}
                targetUsd={targetUsd}
                funded={funded}
                gapUsd={gapUsd}
                plan={plan}
                residenceIso2s={readiness.residenceIso2s}
                returnTo={returnTo}
                place={place}
                onShow={onShow}
                onDismiss={dismiss}
                onBankSent={onBankSent}
            />
        ) : null

    return { gapUsd, openAddMoney, isOpen: open, bankSent: funded ? undefined : bankSent, drawer }
}
