'use client'

import type { BundleInfo } from '@capgo/capacitor-updater'
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react'
import { getStoreUpdatePrompt, type StoreUpdatePrompt } from '@/features/attention/store-update-prompt'
import {
    getEmergencyGate,
    getServerEmergencyGate,
    subscribeKillSwitches,
} from '@/features/kill-switches/kill-switches-store'
import { isEmergencyGateForPlatform } from '@/features/kill-switches/kill-switches.utils'
import { completeOtaLaunchDecision, isSplashVisible } from '@/hooks/useSplashGate'
import { useStoreUpdateOffer } from '@/hooks/useStoreUpdateOffer'
import { isAndroidNativeBridge, isCapacitor, isIOSNative } from '@/utils/capacitor'
import type { OtaApplyOutcome, OtaCheckOutcome } from '@/utils/capgo-updater'
import { importWithChunkRetry } from '@/utils/chunk-error-recovery'
import { runningBundleOutranksBinary } from '@/utils/ota-native-gate'
import { markNativeBootComplete } from '@/utils/native-app-ready'

/**
 * `manual-restart` — a reload was issued but the page outlived it (iOS, which
 * has no programmatic exit), so the user has to close the app themselves.
 * `failed` — nothing was handed to the plugin at all; the app is still on the
 * bundle it started with and the offer is retriable.
 */
export type OtaApplyState = 'idle' | 'applying' | 'manual-restart' | 'failed'
export type EmergencyOtaCheckState = 'idle' | 'checking' | OtaCheckOutcome

export interface OtaUpdateContextValue {
    /** downloaded bundle waiting for a safe launch or explicit restart */
    pendingBundle: BundleInfo | null
    /** a newer native binary is needed and a newer release is confirmed available in this platform's store */
    storeUpdateRequired: boolean
    storeUpdatePrompt: StoreUpdatePrompt | null
    applyState: OtaApplyState
    /** state of an immediate OTA check triggered by emergencyGate mode="ota_now" */
    emergencyOtaState: EmergencyOtaCheckState
    /** restart onto `pendingBundle` now (native only) */
    applyNow: () => Promise<void>
    /** manually re-run an immediate OTA check (native only) */
    retryEmergencyOtaCheck: () => Promise<void>
}

// set() and reload() both tear the page down; still being here this long after
// means neither did, and the app has to be closed by other means
const RELOAD_GRACE_MS = 3_000

const OtaUpdateContext = createContext<OtaUpdateContextValue>({
    pendingBundle: null,
    storeUpdateRequired: false,
    storeUpdatePrompt: null,
    applyState: 'idle',
    emergencyOtaState: 'idle',
    applyNow: async () => {},
    retryEmergencyOtaCheck: async () => {},
})

/**
 * Runs the Capgo updater on native launches (notifyAppReady + one staged
 * update check, see capgo-updater.ts) and exposes what it found, so the
 * profile can offer a restart instead of leaving the bundle to the next
 * cold start. No-op on web.
 */
export function OtaUpdateProvider({ children }: { children: React.ReactNode }) {
    const [pendingBundle, setPendingBundle] = useState<BundleInfo | null>(null)
    const [nativeUpdateRequired, setNativeUpdateRequired] = useState(false)
    const { offer, cutoffs } = useStoreUpdateOffer()
    const storeUpdateRequired = nativeUpdateRequired && offer !== null
    const storeUpdatePrompt = useMemo(() => getStoreUpdatePrompt(offer, cutoffs), [offer, cutoffs])
    const [applyState, setApplyState] = useState<OtaApplyState>('idle')
    const [emergencyOtaState, setEmergencyOtaState] = useState<EmergencyOtaCheckState>('idle')
    const emergencyGate = useSyncExternalStore(subscribeKillSwitches, getEmergencyGate, getServerEmergencyGate)
    const fallbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    // Read and written synchronously: two taps landing in the same tick both see
    // `applyState === 'idle'` in their render's closure and would apply twice.
    const applyingRef = useRef(false)
    const emergencyCheckingRef = useRef(false)
    const emergencyOtaRequestIdRef = useRef(0)
    const pendingEmergencyOtaKeyRef = useRef<string | null>(null)
    const lastEmergencyOtaKeyRef = useRef<string | null>(null)

    useEffect(() => {
        if (!isCapacitor()) return
        let disposed = false
        let cleanup: (() => void) | undefined

        // This check describes already-running JS; it must not depend on a newer
        // candidate existing, and failure must not prevent updater initialization.
        runningBundleOutranksBinary()
            .then((required) => {
                if (!disposed && required) setNativeUpdateRequired(true)
            })
            .catch((err) => console.warn('[capgo] running floor read failed:', err))

        // A download from an earlier launch (or a legacy native queue) may be
        // waiting. Read through the gate, which drops incompatible bundles.
        importWithChunkRetry(() => import('@/utils/capgo-updater'))
            .then((updater) => updater.readStagedBundle({ onStoreUpdateRequired: () => setNativeUpdateRequired(true) }))
            .then((bundle) => {
                if (!disposed && bundle) setPendingBundle((current) => current ?? bundle)
            })
            .catch((err) => console.warn('[capgo] next bundle read failed:', err))

        importWithChunkRetry(() => import('@/utils/capgo-updater'))
            .then(async (updater) => {
                const remove = await updater.initCapgoUpdater({
                    onUpdateAvailable: (bundle) => setPendingBundle(bundle),
                    onStoreUpdateRequired: () => setNativeUpdateRequired(true),
                })
                // Unmounted while init was still resolving: run the cleanup now
                // or the listeners it registered are never removed.
                if (disposed) {
                    remove()
                    return
                }
                cleanup = remove
                // Rendering alone does not prove this bundle can receive its
                // replacement. Keep boot recovery armed until the local updater
                // works too; init schedules its network check without awaiting it.
                markNativeBootComplete()
                // Sequenced after init on purpose: the launch apply writes the
                // pending-apply marker that init's reportPendingApply consumes,
                // and racing them would report this launch's marker as a
                // failure of the previous one. Only while the splash still
                // hides the reload — see applyStagedBundleOnLaunch.
                if (isSplashVisible()) {
                    const staged = await updater.applyStagedBundleOnLaunch()
                    if (!disposed && staged) setPendingBundle((current) => current ?? staged)
                }
            })
            .catch((err) => console.warn('[capgo] ota init failed:', err))
            .finally(completeOtaLaunchDecision)

        return () => {
            disposed = true
            cleanup?.()
            clearTimeout(fallbackTimer.current)
        }
    }, [])

    const applyNow = useCallback(async () => {
        // A failed apply is retriable; 'applying' and 'manual-restart' are not
        // (one is in flight, the other already handed the page to the plugin).
        if (!pendingBundle || applyingRef.current || applyState === 'manual-restart') return
        applyingRef.current = true
        setApplyState('applying')

        let updater: typeof import('@/utils/capgo-updater')
        try {
            updater = await importWithChunkRetry(() => import('@/utils/capgo-updater'))
        } catch (err) {
            console.warn('[capgo] updater chunk failed to load:', err)
            applyingRef.current = false
            setApplyState('failed')
            return
        }

        // Old Android plugins deadlock on set(). Arm next() only for an explicit
        // exit, never for an ordinary background transition such as a passkey.
        if (!(await updater.canRestartInPlace())) {
            if (!(await updater.armStagedBundleForExit(pendingBundle.id))) {
                applyingRef.current = false
                setApplyState('failed')
                return
            }
            updater.markPendingApply(pendingBundle.id)
            setApplyState('manual-restart')
            try {
                const { App } = await importWithChunkRetry(() => import('@capacitor/app'))
                await App.exitApp()
            } catch (err) {
                console.warn('[capgo] exitApp failed:', err)
                await updater.disarmBackgroundApply()
                updater.clearPendingApply()
                applyingRef.current = false
                setApplyState('failed')
            }
            return
        }

        const armWatchdog = () => {
            clearTimeout(fallbackTimer.current)
            fallbackTimer.current = setTimeout(() => {
                if (!isAndroidNativeBridge()) {
                    setApplyState('manual-restart')
                    return
                }
                // exitApp (or its chunk) failing would otherwise strand the modal in
                // 'applying': no close button, no enabled CTA, no way out. Fall back
                // to the instruction iOS already gets.
                importWithChunkRetry(() => import('@capacitor/app'))
                    .then(({ App }) => App.exitApp())
                    .catch((err) => {
                        console.warn('[capgo] exitApp failed:', err)
                        setApplyState('manual-restart')
                    })
            }, RELOAD_GRACE_MS)
        }
        // Armed before set(): a set() that neither reloads nor rejects would
        // otherwise leave the promise pending and the fallback never scheduled.
        // A rejected set() hands over to a re-download, which must not be cut
        // short — the watchdog is dropped for its duration and re-armed once
        // reload() has been issued.
        armWatchdog()
        let outcome: OtaApplyOutcome = 'failed'
        try {
            outcome = await updater.applyStagedBundle(pendingBundle.id, {
                onSetRejected: () => clearTimeout(fallbackTimer.current),
                onRestaged: (bundle) => setPendingBundle(bundle),
            })
        } catch (err) {
            console.warn('[capgo] apply failed:', err)
        }
        // Nothing reached the plugin: no restart is coming, so the watchdog must
        // not fire — it would exit the app on Android, or tell an iOS user to
        // close and reopen for an update that was never staged — and the modal
        // has to become actionable again instead of spinning on 'applying'.
        if (outcome !== 'reloading') {
            clearTimeout(fallbackTimer.current)
            applyingRef.current = false
            setApplyState('failed')
            return
        }
        armWatchdog()
    }, [pendingBundle, applyState])

    const runEmergencyOtaCheck = useCallback(async (gateKey?: string) => {
        if (!isCapacitor()) return
        if (emergencyCheckingRef.current) {
            // Keep the latest replacement gate/retry so it runs as soon as the current check finishes.
            pendingEmergencyOtaKeyRef.current = gateKey ?? '__retry__'
            return
        }
        emergencyCheckingRef.current = true
        const requestId = ++emergencyOtaRequestIdRef.current
        setEmergencyOtaState('checking')
        try {
            const updater = await importWithChunkRetry(() => import('@/utils/capgo-updater'))
            const outcome = await updater.triggerImmediateOtaCheck({
                onUpdateAvailable: (bundle) => {
                    if (requestId === emergencyOtaRequestIdRef.current) setPendingBundle(bundle)
                },
                onStoreUpdateRequired: () => {
                    if (requestId === emergencyOtaRequestIdRef.current) setNativeUpdateRequired(true)
                },
            })
            if (requestId === emergencyOtaRequestIdRef.current) setEmergencyOtaState(outcome)
        } catch (err) {
            console.warn('[capgo] emergency ota check failed:', err)
            if (requestId === emergencyOtaRequestIdRef.current) setEmergencyOtaState('failed')
        } finally {
            emergencyCheckingRef.current = false
            const nextKey = pendingEmergencyOtaKeyRef.current
            if (nextKey !== null) {
                pendingEmergencyOtaKeyRef.current = null
                void runEmergencyOtaCheck(nextKey)
            }
        }
    }, [])

    useEffect(() => {
        if (!isCapacitor()) return
        const platform = isIOSNative() ? 'ios' : 'android'
        const shouldPull = emergencyGate?.mode === 'ota_now' && isEmergencyGateForPlatform(emergencyGate, platform)
        if (!shouldPull) {
            lastEmergencyOtaKeyRef.current = null
            pendingEmergencyOtaKeyRef.current = null
            emergencyOtaRequestIdRef.current += 1
            setEmergencyOtaState('idle')
            return
        }
        const key = `${emergencyGate.title}\0${emergencyGate.body}`
        if (lastEmergencyOtaKeyRef.current === key) return
        lastEmergencyOtaKeyRef.current = key
        void runEmergencyOtaCheck(key)
    }, [emergencyGate, runEmergencyOtaCheck])

    const retryEmergencyOtaCheck = useCallback(() => runEmergencyOtaCheck('__retry__'), [runEmergencyOtaCheck])

    const value = useMemo(
        () => ({
            pendingBundle,
            storeUpdateRequired,
            storeUpdatePrompt,
            applyState,
            emergencyOtaState,
            applyNow,
            retryEmergencyOtaCheck,
        }),
        [
            pendingBundle,
            storeUpdateRequired,
            storeUpdatePrompt,
            applyState,
            emergencyOtaState,
            applyNow,
            retryEmergencyOtaCheck,
        ]
    )

    return <OtaUpdateContext.Provider value={value}>{children}</OtaUpdateContext.Provider>
}

export const useOtaUpdate = () => useContext(OtaUpdateContext)
