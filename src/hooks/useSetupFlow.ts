'use client'

import { useNativePlatform } from '@/utils/native-platform'
import { type ISetupStep, type ScreenId } from '@/components/Setup/Setup.types'
import { useFlowStepper } from '@/hooks/useFlowStepper'
import type { FlowStepGuard } from '@/hooks/useFlowStepper.types'
import { useSetupFlowContext } from '@/features/setup/SetupFlowContext'

import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'

/** ?screen= is the cursor; ?step=signup starts after Welcome at entry. */
export const SETUP_SCREEN_PARAM = 'screen'

/*
 * The cursor a clean /setup URL means, pinned to a screen the runtime filter
 * never removes. Do not derive this from steps[0]: that value can move as a
 * filtered list arrives and leave the cursor outside the active flow.
 */
export const SETUP_DEFAULT_SCREEN: ScreenId = 'landing'

/** Registration completes on Passkey; Email is the irreversible boundary. */
export const postRegistrationScreen = (screenIds: readonly ScreenId[]): ScreenId =>
    screenIds.includes('passkey')
        ? (screenIds[screenIds.indexOf('passkey') + 1] ?? 'notification-email')
        : 'notification-email'

/**
 * The setup flow's cursor: a named screen id in the URL (?screen=signup),
 * driven by the shared stepper (TASK-21460). This replaced a redux numeric
 * index into the runtime-filtered step list whose next/previous clamps
 * silently dead-ended (TASK-21404).
 *
 * history: 'push' on web — a deliberate deviation from the design.md default:
 * the signup funnel wants the browser Back button to walk the steps (mobile
 * users reflexively use it), which is the contract the old useSetupStepUrlSync
 * pushState mirror established. On NATIVE it is 'replace' (also the mirror's
 * contract): hardware Back is consumed by useSetupBackHandler, which calls
 * handleBack directly — pushed WebView entries would never be consumed during
 * the flow, and Back after completing setup would pop through stale /setup
 * entries back into onboarding (Chip review round 1). Point of no return:
 * once registration completes, the page locks every step before Email.
 */
export const useSetupFlow = () => {
    const nativePlatform = useNativePlatform()

    const {
        masterScreenIds,
        steps,
        isLoading,
        setIsLoading,
        direction,
        setDirection,
        noBackLockScreenId,
        registrationInProgress,
        onFinish,
    } = useSetupFlowContext()

    const screenIds = useMemo<ScreenId[]>(
        // before the layout populates the filtered list, accept every master
        // screen id — a narrower placeholder would make the stepper's guard
        // effect rewrite a valid ?screen= away before the steps arrive.
        // Nothing renders during that window (the page's entry determination
        // is still loading).
        () => (steps.length > 0 ? steps.map((s) => s.screenId) : [...masterScreenIds]),
        [masterScreenIds, steps]
    )

    // The point of no return lives in the flow context, armed by the PAGE
    // only once the no-back step is actually VISIBLE (stepRendered). Deriving
    // it from "the URL selected this step" locked stale terminal URLs
    // (/setup?screen=sign-test-transaction in a fresh session) before the
    // entry resolver could replace them (Chip review round 2).
    const guards = useMemo(() => {
        if (registrationInProgress && !noBackLockScreenId && screenIds.includes('passkey')) {
            return Object.fromEntries(
                screenIds.filter((id) => id !== 'passkey').map((id) => [id, { ok: false, fallback: 'passkey' }])
            ) as Partial<Record<ScreenId, FlowStepGuard<ScreenId>>>
        }
        if (!noBackLockScreenId) return undefined
        const lockIndex = screenIds.indexOf(noBackLockScreenId)
        if (lockIndex <= 0) return undefined
        const result: Partial<Record<ScreenId, FlowStepGuard<ScreenId>>> = {}
        for (let i = 0; i < lockIndex; i++) {
            result[screenIds[i]] = { ok: false, fallback: noBackLockScreenId }
        }
        return result
    }, [screenIds, noBackLockScreenId, registrationInProgress])

    const stepper = useFlowStepper<ScreenId>({
        steps: screenIds,
        defaultStep: SETUP_DEFAULT_SCREEN,
        urlKey: SETUP_SCREEN_PARAM,
        // A host outside /setup (onFinish: /verify's setup step) replaces on web too: its close and the ID check's
        // exit leave through history, and a pushed screen would keep them inside /verify (TASK-25133).
        history: nativePlatform.isNativeBridge || onFinish ? 'replace' : 'push',
        guards,
    })

    const currentIndex = screenIds.indexOf(stepper.step)
    const step: ISetupStep | undefined = steps[currentIndex]
    // Browser history changes bypass handleBack/setScreenId. Derive arrival
    // direction from the cursor too, before a newly mounted step chooses its view.
    const previous = useRef({ screenId: stepper.step, index: currentIndex })
    const cursorChanged = previous.current.screenId !== stepper.step
    const arrivalDirection = cursorChanged ? (currentIndex >= previous.current.index ? 1 : -1) : direction
    useLayoutEffect(() => {
        if (cursorChanged) setDirection(arrivalDirection)
        previous.current = { screenId: stepper.step, index: currentIndex }
    }, [stepper.step, currentIndex, cursorChanged, arrivalDirection, setDirection])

    const setScreenId = useCallback(
        (screenId: ScreenId, options?: { history?: 'replace' | 'push' }) => {
            if (!screenIds.includes(screenId)) return Promise.resolve()
            const targetIndex = screenIds.indexOf(screenId)
            setDirection(targetIndex >= currentIndex ? 1 : -1)
            return stepper.goTo(screenId, options).then(() => undefined)
        },
        [screenIds, currentIndex, setDirection, stepper]
    )

    const handleNext = useCallback(
        async (callback?: () => Promise<boolean>, screenId?: ScreenId) => {
            setIsLoading(true)
            try {
                if (callback) {
                    const isValid = await callback()
                    if (!isValid) return
                }
                if (screenId && screenIds.includes(screenId)) {
                    await setScreenId(screenId)
                    return
                }
                // explicit end-of-list — no silent clamp (TASK-21404)
                const next = screenIds[currentIndex + 1]
                if (next) {
                    setDirection(1)
                    await stepper.goTo(next)
                } else if (onFinish) {
                    await onFinish()
                }
            } finally {
                setIsLoading(false)
            }
        },
        [screenIds, currentIndex, setScreenId, setDirection, setIsLoading, stepper, onFinish]
    )

    const handleBack = useCallback(() => {
        const previous = screenIds[currentIndex - 1]
        if (!previous) return Promise.resolve()
        setDirection(-1)
        return stepper.goTo(previous).then(() => undefined)
    }, [screenIds, currentIndex, setDirection, stepper])

    return {
        step,
        currentIndex,
        direction: arrivalDirection,
        isFirstStep: currentIndex === 0,
        isLastStep: currentIndex === screenIds.length - 1,
        isLoading,
        handleNext,
        handleBack,
        setScreenId,
    }
}
