'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { PERK_HOLD_DURATION_MS } from '@/constants/general.consts'
import { shootDoubleStarConfetti } from '@/utils/confetti'
import { cancelHaptic, notifyHaptic, vibrateHaptic } from '@/utils/haptics'
import type { ShakeIntensity } from '@/utils/perk.utils'
import type { PaidReward } from './paidReward'

// Module scope ON PURPOSE. The page remounts the whole flow under a new key
// (`${qrCode}|${timestamp}` in qr-pay/page.tsx), which mounts a NEW hook
// instance — an instance-level ref can never cancel the PREVIOUS instance's
// deferred dismissal capture, so every keyed remount fired a phantom
// REWARD_CLAIM_DISMISSED. At most one capture can be pending at a time; any
// newly mounting instance (StrictMode replay or keyed remount) cancels it, so
// only a real navigation away reports a dismissal.
let pendingDismissTimer: ReturnType<typeof setTimeout> | null = null

/**
 * A reward the user can act on: reserved server-side (`eligible`, set only
 * after durable issuance) and not already known to have failed its payout.
 * `pending` counts — the entitlement is reserved and settles later. `failed`
 * is the API keeping `eligible: true` so the entitlement survives for
 * reconciliation; nothing to hold for, celebrate or report as claimed.
 * A legacy response without `payoutStatus` behaves as before.
 */
function isRewardOffered(reward: PaidReward | null): boolean {
    return !!reward?.perk?.eligible && reward.perk.payoutStatus !== 'failed'
}

/**
 * The hold-to-claim gesture: progress, shake, haptics, confetti, and the
 * shown/claimed/dismissed analytics. Mounted by the success view only, so
 * every timer dies with the screen that started it. The same gesture for every
 * provider: `reward` is the paid payment's reward, `onClaimed` marks it revealed.
 */
export function usePerkHoldToClaim(reward: PaidReward | null, onClaimed: () => void) {
    const [isShaking, setIsShaking] = useState(false)
    const [shakeIntensity, setShakeIntensity] = useState<ShakeIntensity>('none')
    const [perkClaimed, setPerkClaimed] = useState(false)
    const [holdProgress, setHoldProgress] = useState(0)
    const holdTimerRef = useRef<NodeJS.Timeout | null>(null)
    const progressIntervalRef = useRef<NodeJS.Timeout | null>(null)
    const holdStartTimeRef = useRef<number | null>(null)

    const rewardOffered = isRewardOffered(reward)
    // The hold timer fires up to PERK_HOLD_DURATION_MS after it was armed;
    // the celebration must judge the payment as it is THEN, not as captured.
    const rewardRef = useRef(reward)
    useEffect(() => {
        rewardRef.current = reward
    }, [reward])

    // Analytics tracking refs — read by the unmount capture below
    const hasTrackedPerkShown = useRef(false)
    const perkClaimedRef = useRef(false)

    // Cleanup timers on unmount
    useEffect(() => {
        return () => {
            if (holdTimerRef.current) clearTimeout(holdTimerRef.current)
            if (progressIntervalRef.current) clearInterval(progressIntervalRef.current)
            holdStartTimeRef.current = null
        }
    }, [])

    // A reward withdrawn mid-hold (payout reported failed while the button was
    // held) must not leave the screen shaking towards a claim that will not come.
    useEffect(() => {
        if (rewardOffered) return
        if (holdTimerRef.current) clearTimeout(holdTimerRef.current)
        holdTimerRef.current = null
        if (progressIntervalRef.current) clearInterval(progressIntervalRef.current)
        progressIntervalRef.current = null
        holdStartTimeRef.current = null
        setHoldProgress(0)
        setIsShaking(false)
        setShakeIntensity('none')
    }, [rewardOffered])

    // Track reward claim shown + surprise moment when perk UI appears after payment
    useEffect(() => {
        perkClaimedRef.current = perkClaimed
    }, [perkClaimed])

    useEffect(() => {
        // a reward already claimed (read so after a reload) is shown revealed, not offered: no shown event
        if (rewardOffered && reward?.perk && !reward.perk.claimed && !perkClaimed && !hasTrackedPerkShown.current) {
            hasTrackedPerkShown.current = true
            const eventProps = {
                amount_usd: reward.perk.amountSponsored,
                discount_pct: reward.perk.discountPercentage,
                merchant: reward.merchantName,
                // tells a v2 perk from a v3 Rewards payback
                source: reward.source ?? 'perk',
            }
            posthog.capture(ANALYTICS_EVENTS.REWARD_CLAIM_SHOWN, eventProps)
            posthog.capture(ANALYTICS_EVENTS.SURPRISE_MOMENT_SHOWN, eventProps)
        }
    }, [rewardOffered, perkClaimed, reward])

    // Track dismiss: user navigated away after seeing the perk without claiming.
    // The capture is deferred one tick and cancelled by ANY remount — StrictMode
    // replay or the page's keyed remount — via the module-level timer above, so
    // neither can fire a phantom dismissal, and the timer nulling itself keeps
    // the capture at most once per pending unmount.
    useEffect(() => {
        if (pendingDismissTimer) {
            clearTimeout(pendingDismissTimer)
            pendingDismissTimer = null
        }
        return () => {
            if (hasTrackedPerkShown.current && !perkClaimedRef.current) {
                const source = rewardRef.current?.source ?? 'perk'
                pendingDismissTimer = setTimeout(() => {
                    pendingDismissTimer = null
                    posthog.capture(ANALYTICS_EVENTS.REWARD_CLAIM_DISMISSED, { source })
                }, 0)
            }
        }
    }, [])

    // DEV NOTE: This is an OPTIMISTIC claim flow for better UX
    // We immediately show success UI and trigger confetti, then claim in background
    // If claim fails, we show error post-factum but keep the user in success state
    const claimPerk = useCallback(() => {
        // Confetti needs a reward the API actually reserved for THIS payment
        // and has not reported as failed — judged now, not when the hold began.
        const payment = rewardRef.current
        if (!payment?.paymentId || !isRewardOffered(payment)) return

        // 1. IMMEDIATELY show success UI (optimistic)
        setPerkClaimed(true)

        // 2. Reset shake and show success with confetti RIGHT AWAY
        setIsShaking(false)
        setShakeIntensity('none')
        setHoldProgress(0)

        // 3. Final success haptic feedback - POWERFUL celebratory double pulse!
        notifyHaptic('success')

        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            shootDoubleStarConfetti({ origin: { x: 0.5, y: 0.5 } })
        }

        // 5. Surface the reward. The perk was already issued server-side during
        //    QR-payment processing, and reward.perk already carries the
        //    sponsored amount from that response — so mark it revealed and
        //    report it directly. `claimed` is this screen's reveal flag only;
        //    the payout transfer settles later and is `perk.payoutStatus` /
        //    `perk.txHash`. This hook only ever reads `payoutStatus` (to
        //    refuse a failed one) and never requests a payout — no server
        //    call belongs here. (The old /perks/claim round-trip
        //    took a mantecaTransferId the endpoint no longer accepts — it now
        //    requires a usageId the client never has — so it always 400'd: pure
        //    Sentry noise, and REWARD_CLAIMED never fired because it lived in the
        //    never-reached success branch. The error it set was invisible here —
        //    the success screen doesn't render errorMessage.)
        const claimedPerk = payment.perk
        if (claimedPerk) {
            posthog.capture(ANALYTICS_EVENTS.REWARD_CLAIMED, {
                amount_usd: claimedPerk.amountSponsored,
                discount_pct: claimedPerk.discountPercentage,
                source: payment.source ?? 'perk',
            })
            onClaimed()
        }
    }, [onClaimed])

    // Hold-to-claim mechanics
    const cancelHold = useCallback(() => {
        const PREVIEW_DURATION_MS = 500

        // Calculate how long the user held
        const elapsed = holdStartTimeRef.current ? Date.now() - holdStartTimeRef.current : 0

        // Clear the completion timer (we'll never complete on release)
        if (holdTimerRef.current) clearTimeout(holdTimerRef.current)
        holdTimerRef.current = null

        // If it was a quick tap, let the preview animation continue for 500ms before resetting
        if (elapsed > 0 && elapsed < PREVIEW_DURATION_MS) {
            const remainingPreviewTime = PREVIEW_DURATION_MS - elapsed

            // Let animations continue for the preview duration
            const resetTimer = setTimeout(() => {
                // Clean up after preview
                if (progressIntervalRef.current) clearInterval(progressIntervalRef.current)
                progressIntervalRef.current = null
                setHoldProgress(0)
                setIsShaking(false)
                setShakeIntensity('none')
                holdStartTimeRef.current = null

                cancelHaptic()
            }, remainingPreviewTime)

            holdTimerRef.current = resetTimer
        } else {
            // Released after preview duration - reset immediately
            if (progressIntervalRef.current) clearInterval(progressIntervalRef.current)
            progressIntervalRef.current = null
            setHoldProgress(0)
            setIsShaking(false)
            setShakeIntensity('none')
            holdStartTimeRef.current = null

            cancelHaptic()
        }
    }, [])

    const startHold = useCallback(() => {
        // Same live verdict as the claim: a failed payout gets no hold at all —
        // no timers, no shake, no progress vibration to reject later.
        if (!isRewardOffered(rewardRef.current)) return

        setHoldProgress(0)
        setIsShaking(true)

        const startTime = Date.now()
        holdStartTimeRef.current = startTime
        let lastIntensity: 'weak' | 'medium' | 'strong' | 'intense' = 'weak'

        // Update progress and shake intensity
        const interval = setInterval(() => {
            const elapsed = Date.now() - startTime
            const progress = Math.min((elapsed / PERK_HOLD_DURATION_MS) * 100, 100)
            setHoldProgress(progress)

            // Progressive shake intensity with haptic feedback
            let newIntensity: 'weak' | 'medium' | 'strong' | 'intense' = 'weak'
            if (progress < 25) {
                newIntensity = 'weak'
            } else if (progress < 50) {
                newIntensity = 'medium'
            } else if (progress < 75) {
                newIntensity = 'strong'
            } else {
                newIntensity = 'intense'
            }

            // Trigger haptic feedback when intensity changes
            if (newIntensity !== lastIntensity) {
                // Progressive vibration patterns that match shake intensity - MAX STRENGTH!
                switch (newIntensity) {
                    case 'weak':
                        vibrateHaptic(50) // Short but noticeable pulse
                        break
                    case 'medium':
                        vibrateHaptic([100, 40, 100]) // Medium pulse pattern
                        break
                    case 'strong':
                        vibrateHaptic([150, 40, 150, 40, 150]) // Strong pulse pattern
                        break
                    case 'intense':
                        vibrateHaptic([200, 40, 200, 40, 200, 40, 200]) // INTENSE pulse pattern
                        break
                }
                lastIntensity = newIntensity
            }

            setShakeIntensity(newIntensity)

            if (progress >= 100) {
                clearInterval(interval)
            }
        }, 50)

        progressIntervalRef.current = interval

        // Complete after hold duration
        const timer = setTimeout(() => {
            claimPerk()
        }, PERK_HOLD_DURATION_MS)

        holdTimerRef.current = timer
    }, [claimPerk])

    return { rewardOffered, perkClaimed, holdProgress, isShaking, shakeIntensity, startHold, cancelHold }
}
