'use client'

import { type ReactNode, useEffect, useRef, useState } from 'react'
import { parseAsString, parseAsStringEnum, useQueryState } from 'nuqs'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useOptionalAuth } from '@/context/authContext'
import { kycGateMode } from '@/features/paperwork-verification/kycGate'
import { KycGateOnVerify } from './KycGateOnVerify'
import { KYC_GATE_UNLOCKED_PARAM } from './kycGateRoutes'
import { KycGateUnlockedOnVerify } from './KycGateUnlockedOnVerify'

/**
 * What /verify shows in place of the ID check for a person the gate applies to: the gate while it is required,
 * then, once, the "unlocked" moment for someone who just passed it here or came back from the checkout. Null for
 * everyone else, and for an API without the field: their /verify is unchanged.
 */
export function useKycGateScreen(onExit: () => void): ReactNode {
    const gate = useOptionalAuth()?.user?.kycDepositGate
    const [arrived] = useQueryState(KYC_GATE_UNLOCKED_PARAM, parseAsStringEnum(['unlocked'] as const))
    const [gateStep, setGateStep] = useQueryState('gate', parseAsString)
    const [gateShown, setGateShown] = useState(false)
    const [unlockedDone, setUnlockedDone] = useState(false)
    const trackedCompleted = useRef(false)

    if (gate?.required && !gateShown) setGateShown(true)

    // Clear ?gate=checkout or ?gate=card from the URL once the gate unlocks so Account unlocked / /verify stay clean.
    useEffect(() => {
        if (!gate?.required && (gateStep === 'checkout' || gateStep === 'card')) {
            void setGateStep(null)
        }
    }, [gate?.required, gateStep, setGateStep])

    // Emit money_completed once when the API confirms the gate passed (never on raw wallet balance).
    useEffect(() => {
        if (!gate?.passed || !(gateShown || arrived) || trackedCompleted.current) return
        trackedCompleted.current = true
        posthog.capture(ANALYTICS_EVENTS.KYC_GATE_MONEY_COMPLETED, {
            arm: kycGateMode(gate),
            required_usd: gate.requiredUsd,
        })
    }, [gate, gateShown, arrived])

    if (gate?.required) return <KycGateOnVerify gate={gate} onExit={onExit} />
    if (gate?.passed && (gateShown || arrived) && !unlockedDone)
        return <KycGateUnlockedOnVerify gate={gate} onVerify={() => setUnlockedDone(true)} onExit={onExit} />
    return null
}
