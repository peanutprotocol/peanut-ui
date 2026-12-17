import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { getAuthToken } from '@/utils/auth-token'
import { isCapacitor } from '@/utils/capacitor'
import { DEFAULT_KILL_SWITCHES, KILL_SWITCHES_PATH, KILL_SWITCHES_STORAGE_KEY } from './kill-switches.consts'
import type { AppUpdateCutoffs, EmergencyGate, KillSwitches } from './kill-switches.types'
import {
    parseAppUpdateCutoffs,
    parseEmergencyGate,
    resolveKillSwitches,
    sanitizeKillSwitches,
} from './kill-switches.utils'

/*
 * Kill switches come from our API. Until the first answer arrives (or when the
 * API cannot be reached) the app uses what the last good answer saved on this
 * device, and the built-in defaults for the rest.
 *
 * Saved in localStorage on web and native: the read is synchronous, so saved
 * values apply before the first render. Losing it (e.g. iOS storage eviction)
 * only means the defaults apply until the next fetch.
 */

function readSaved(): unknown {
    try {
        const raw = localStorage.getItem(KILL_SWITCHES_STORAGE_KEY)
        return raw ? JSON.parse(raw) : null
    } catch {
        return null
    }
}

let current: KillSwitches =
    typeof window === 'undefined' ? DEFAULT_KILL_SWITCHES : resolveKillSwitches(null, readSaved())
const listeners = new Set<() => void>()

// Update cutoffs are only trusted for the current native foreground. They never
// use the incident switches' persisted fallback.
interface NativeStoreUpdatePolicy {
    foreground: number | null
    cutoffs?: AppUpdateCutoffs
}
const inactiveUpdatePolicy: NativeStoreUpdatePolicy = { foreground: null }
let nativeUpdatePolicy = inactiveUpdatePolicy
let foregroundCount = 0

export const getNativeStoreUpdatePolicy = (): NativeStoreUpdatePolicy => nativeUpdatePolicy
export const getServerNativeStoreUpdatePolicy = (): NativeStoreUpdatePolicy => inactiveUpdatePolicy

// Session-scoped only: never persisted to localStorage so a cleared gate or a
// different account on the same device never inherits a previous user's gate.
let currentEmergencyGate: EmergencyGate | null = null
let sessionGeneration = 0

export const getEmergencyGate = (): EmergencyGate | null => currentEmergencyGate
export const getServerEmergencyGate = (): EmergencyGate | null => null

export function clearEmergencyGate(): void {
    if (currentEmergencyGate === null) return
    currentEmergencyGate = null
    listeners.forEach((listener) => listener())
}

// true once the API answered in this app session; until then the values are only saved or default
let answered = false

/** Current values, for code outside React. Components use `useKillSwitches`. */
export const getKillSwitches = (): KillSwitches => current

/** True once a fetch has answered in this app session. */
export const hasKillSwitchesAnswered = (): boolean => answered

// the offer promises money, so a saved true from an earlier session never shows it: only this session's answer counts
export const isReferralOfferLive = (): boolean => answered && current.referralV3OfferLive

export function subscribeKillSwitches(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

const killSwitchesPayloadDecoder = customDecoder<Record<string, unknown>>('GET /config/kill-switches', (body) =>
    body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
)

async function fetchKillSwitches(foreground: number | null, authenticated: boolean, generation: number): Promise<void> {
    let server: Record<string, unknown>
    try {
        // On web authReady() is instant; on native only attach auth once a token is
        // already hydrated or when explicitly requested after auth settles, so cold-start
        // maintenance checks never park behind native storage hydration.
        const includeAuth = authenticated || !isCapacitor() || Boolean(getAuthToken())
        // a failure here is expected and handled (saved values stay), so it leaves only a breadcrumb
        const response = await apiFetch(KILL_SWITCHES_PATH, { includeAuth, callerReportsFailures: true })
        if (!response.ok || generation !== sessionGeneration) return
        const decoded = await decodeApiResponse(response, killSwitchesPayloadDecoder, {
            route: KILL_SWITCHES_PATH,
            method: 'GET',
            fallbackMessage: 'Invalid kill-switches response',
        })
        if (!decoded.ok || generation !== sessionGeneration) return
        server = decoded.data
    } catch {
        return
    }
    // a good answer replaces the saved values: a key it leaves out is unset and falls back to its default
    const sanitized = sanitizeKillSwitches(server)
    try {
        localStorage.setItem(KILL_SWITCHES_STORAGE_KEY, JSON.stringify(sanitized))
    } catch {}
    const next = resolveKillSwitches(sanitized, null)
    const firstAnswer = !answered
    answered = true
    const cutoffs =
        foreground !== null && foreground === nativeUpdatePolicy.foreground && server && typeof server === 'object'
            ? parseAppUpdateCutoffs((server as Record<string, unknown>).appUpdateCutoffs)
            : undefined
    if (cutoffs) nativeUpdatePolicy = { foreground, cutoffs }
    const nextEmergencyGate = parseEmergencyGate(server.emergencyGate)
    const emergencyGateChanged = JSON.stringify(nextEmergencyGate) !== JSON.stringify(currentEmergencyGate)
    if (emergencyGateChanged) currentEmergencyGate = nextEmergencyGate
    if (JSON.stringify(next) !== JSON.stringify(current)) current = next
    else if (!firstAnswer && !cutoffs && !emergencyGateChanged) return
    listeners.forEach((listener) => listener())
}

let inFlight: {
    foreground: number | null
    authenticated: boolean
    generation: number
    request: Promise<void>
} | null = null

/** Fetches the switches. Calls made while one is running share it unless an authenticated refresh is requested. */
export function refreshKillSwitches(options?: { authenticated?: boolean }): Promise<void> {
    const authenticated = options?.authenticated === true
    if (inFlight && inFlight.generation === sessionGeneration) {
        if (authenticated && !inFlight.authenticated) {
            const gen = sessionGeneration
            return inFlight.request.then(() => {
                if (gen === sessionGeneration) return refreshKillSwitches({ authenticated: true })
                return undefined
            })
        }
        return inFlight.request
    }
    const { foreground, cutoffs } = nativeUpdatePolicy
    const generation = sessionGeneration
    const request = fetchKillSwitches(foreground, authenticated, generation).finally(() => {
        if (inFlight?.request === request) inFlight = null
    })
    inFlight = { foreground, authenticated, generation, request }
    if (cutoffs) {
        nativeUpdatePolicy = { foreground }
        listeners.forEach((listener) => listener())
    }
    return request
}

/**
 * Invalidates any in-flight fetch on login, logout, or direct account switch so a
 * delayed response for a previous account can never restore its gate or cutoffs.
 */
export function resetKillSwitchesSession(authenticated: boolean): Promise<void> {
    sessionGeneration += 1
    inFlight = null
    let changed = false
    if (currentEmergencyGate !== null) {
        currentEmergencyGate = null
        changed = true
    }
    if (nativeUpdatePolicy.cutoffs) {
        nativeUpdatePolicy = { foreground: nativeUpdatePolicy.foreground }
        changed = true
    }
    if (changed) listeners.forEach((listener) => listener())
    return refreshKillSwitches({ authenticated })
}

function syncNativeForeground(isActive: boolean): void {
    if (isActive === (nativeUpdatePolicy.foreground !== null)) return
    const foreground = isActive ? ++foregroundCount : null
    nativeUpdatePolicy = foreground === null ? inactiveUpdatePolicy : { foreground }
    listeners.forEach((listener) => listener())
    if (foreground === null) return

    if (inFlight && inFlight.foreground !== foreground) {
        // A request from before the resume may still update incident switches,
        // but only a request begun this foreground can unlock update prompts.
        void inFlight.request.then(() => {
            if (nativeUpdatePolicy.foreground === foreground) void refreshKillSwitches()
        })
    } else {
        void refreshKillSwitches()
    }
}

let started = false

/** Fetches now and again each time the user comes back to the app. No polling. */
export function startKillSwitches(): void {
    if (started || typeof window === 'undefined') return
    started = true
    const native = isCapacitor()
    const isVisible = () => document.visibilityState === 'visible'
    if (native && isVisible()) syncNativeForeground(true)
    else void refreshKillSwitches()
    document.addEventListener('visibilitychange', () => {
        if (native) syncNativeForeground(isVisible())
        else if (isVisible()) void refreshKillSwitches()
    })
    // Android WebViews do not reliably fire visibilitychange on resume
    if (native) {
        void import('@capacitor/app')
            .then(({ App }) => App.addListener('appStateChange', ({ isActive }) => syncNativeForeground(isActive)))
            .catch(() => {})
    }
}
