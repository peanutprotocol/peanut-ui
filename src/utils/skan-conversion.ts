import type { paths } from '@/types/api.generated'
import { decodeApiResponseOrThrow, openApiDecoder } from './api-decode'
import { apiFetch } from './api-fetch'
import { isDemoMode } from './demo'
import { nativeCapability } from './native-capability'
import { captureSessionFence } from './session-fence'

export type SkanCoarseValue = 'low' | 'medium' | 'high'
export type SkanServerDecision =
    paths['/users/me/ad-measurement/skan']['get']['responses'][200]['content']['application/json']

export interface SkanStoredState {
    started: boolean
    firstLaunchAt: string
    lastFine: number
    lastCoarse: SkanCoarseValue
    locked: boolean
    lastAssertedAt: number
}

export type SkanUpdateAction =
    | { send: false; reason: 'ineligible' | 'locked' | 'downgrade' | 'up_to_date' }
    | {
          send: true
          fine: number
          coarse: SkanCoarseValue
          lockWindow: boolean
          reason: 'upgrade' | 'lock' | 'reassert'
      }

interface SkanConversionPlugin {
    updateConversionValue(options: {
        fine: number
        coarse: SkanCoarseValue
        lockWindow: boolean
    }): Promise<{ value: boolean }>
    getFirstLaunchAt(options?: undefined): Promise<{ firstLaunchAt: string | null }>
}

// App-local iOS plugin (ios/App/App/SkanConversionPlugin.swift). Older binaries
// and other platforms answer false/null, so nothing is stored and a later binary retries.
const SkanConversion = nativeCapability<SkanConversionPlugin>('SkanConversion', { platforms: ['ios'] })

/**
 * Read-only accessor for the native iOS first-launch ISO timestamp (or null on
 * unsupported platforms/binaries). Does not mutate SKAN conversion state.
 */
export async function getIosFirstLaunchAt(): Promise<string | null> {
    if (!SkanConversion.isSupportedPlatform()) return null
    const result = await SkanConversion.call('getFirstLaunchAt', undefined, () => ({ firstLaunchAt: null }))
    return typeof result.firstLaunchAt === 'string' && result.firstLaunchAt.length > 0 ? result.firstLaunchAt : null
}

export const SKAN_STATE_KEY = 'skan-conversion-state'
/** SKAN 4 windows (Days 0-2, 3-7, 8-35) do not carry values forward; re-assert daily on foreground. */
export const SKAN_REASSERT_INTERVAL_MS = 24 * 60 * 60_000

const SKAN_PATH = '/users/me/ad-measurement/skan'
const skanDecoder = openApiDecoder('GET /users/me/ad-measurement/skan')
const skanMeta = { route: SKAN_PATH, method: 'GET', fallbackMessage: 'SKAN conversion request failed' }

const COARSE_RANK: Readonly<Record<SkanCoarseValue, number>> = {
    low: 0,
    medium: 1,
    high: 2,
}

function isCoarseValue(value: unknown): value is SkanCoarseValue {
    return value === 'low' || value === 'medium' || value === 'high'
}

function parseStoredState(raw: string | null): SkanStoredState | null {
    if (!raw) return null
    try {
        const parsed = JSON.parse(raw) as Partial<SkanStoredState>
        if (
            !parsed ||
            typeof parsed !== 'object' ||
            typeof parsed.firstLaunchAt !== 'string' ||
            parsed.firstLaunchAt.length === 0 ||
            typeof parsed.started !== 'boolean' ||
            typeof parsed.lastFine !== 'number' ||
            !Number.isInteger(parsed.lastFine) ||
            parsed.lastFine < 0 ||
            parsed.lastFine > 63 ||
            !isCoarseValue(parsed.lastCoarse) ||
            typeof parsed.locked !== 'boolean' ||
            typeof parsed.lastAssertedAt !== 'number'
        ) {
            return null
        }
        return {
            started: parsed.started,
            firstLaunchAt: parsed.firstLaunchAt,
            lastFine: parsed.lastFine,
            lastCoarse: parsed.lastCoarse,
            locked: parsed.locked,
            lastAssertedAt: parsed.lastAssertedAt,
        }
    } catch {
        return null
    }
}

/**
 * Pure SKAN 4 client decision (modelled by verification/tla/SkanConversionLifecycle.tla).
 * Never credits an ineligible/prior account, never downgrades fine or coarse, never writes
 * after lockWindow, and re-asserts after 24h so SKAN 4 Windows 2 & 3 never emit empty postbacks.
 */
export function decideSkanUpdate(state: SkanStoredState, server: SkanServerDecision, nowMs: number): SkanUpdateAction {
    if (!server.eligible) return { send: false, reason: 'ineligible' }
    if (state.locked) return { send: false, reason: 'locked' }

    const fine =
        typeof server.fineValue === 'number' &&
        Number.isInteger(server.fineValue) &&
        server.fineValue >= 0 &&
        server.fineValue <= 63
            ? server.fineValue
            : state.lastFine

    // Never downgrade fine value.
    if (fine < state.lastFine) return { send: false, reason: 'downgrade' }

    const requestedCoarse = isCoarseValue(server.coarseValue) ? server.coarseValue : state.lastCoarse
    const coarse = COARSE_RANK[requestedCoarse] < COARSE_RANK[state.lastCoarse] ? state.lastCoarse : requestedCoarse
    const lockWindow = server.lockWindow === true

    if (fine > state.lastFine || COARSE_RANK[coarse] > COARSE_RANK[state.lastCoarse]) {
        return { send: true, fine, coarse, lockWindow, reason: 'upgrade' }
    }
    if (lockWindow) {
        return { send: true, fine, coarse, lockWindow: true, reason: 'lock' }
    }
    if (nowMs - state.lastAssertedAt >= SKAN_REASSERT_INTERVAL_MS) {
        return { send: true, fine, coarse, lockWindow: false, reason: 'reassert' }
    }
    return { send: false, reason: 'up_to_date' }
}

async function sync(userId: string | null | undefined): Promise<void> {
    if (!SkanConversion.isSupportedPlatform() || isDemoMode()) return
    const { Preferences } = await import('@capacitor/preferences')
    const send = async (options: { fine: number; coarse: SkanCoarseValue; lockWindow: boolean }) =>
        (await SkanConversion.call('updateConversionValue', options, () => ({ value: false }))).value
    const save = (next: SkanStoredState) => Preferences.set({ key: SKAN_STATE_KEY, value: JSON.stringify(next) })

    let state = parseStoredState((await Preferences.get({ key: SKAN_STATE_KEY })).value)

    if (!state || !state.started) {
        const nativeLaunch = await SkanConversion.call('getFirstLaunchAt', undefined, () => ({
            firstLaunchAt: null,
        }))
        const nowMs = Date.now()
        const firstLaunchAt =
            (typeof nativeLaunch.firstLaunchAt === 'string' && nativeLaunch.firstLaunchAt.length > 0
                ? nativeLaunch.firstLaunchAt
                : null) ??
            state?.firstLaunchAt ??
            new Date(nowMs).toISOString()

        // Fallback Launch #1 open in case the native AppDelegate call did not run yet.
        if (!(await send({ fine: 0, coarse: 'low', lockWindow: false }))) return
        state = {
            started: true,
            firstLaunchAt,
            lastFine: 0,
            lastCoarse: 'low',
            locked: false,
            lastAssertedAt: nowMs,
        }
        await save(state)
    }

    if (!userId || state.locked) return

    const fence = captureSessionFence(userId)
    if (fence.ready) await fence.ready
    const query = `?firstLaunchAt=${encodeURIComponent(state.firstLaunchAt)}`
    const response = await apiFetch(SKAN_PATH + query, {
        method: 'GET',
        redactTelemetry: true,
        beforeDispatch: fence.current,
    })
    const server = await decodeApiResponseOrThrow<SkanServerDecision>(response, skanDecoder, skanMeta)
    const decision = decideSkanUpdate(state, server, Date.now())
    if (!decision.send) return

    const ok = await send({
        fine: decision.fine,
        coarse: decision.coarse,
        lockWindow: decision.lockWindow,
    })
    if (!ok) return

    await save({
        ...state,
        lastFine: decision.fine,
        lastCoarse: decision.coarse,
        locked: state.locked || decision.lockWindow,
        lastAssertedAt: Date.now(),
    })
}

let queue: Promise<void> = Promise.resolve()

/**
 * iOS native only. Opens the SKAdNetwork 4 window on Launch #1, queries the server
 * for the monotonic fine/coarse/lockWindow value when signed in, and re-asserts daily
 * on foreground so SKAN 4 Windows 2 & 3 never emit empty postbacks.
 * Calls run in order inside a serialized queue.
 */
export function syncSkanConversion(userId?: string | null): Promise<void> {
    queue = queue.then(() => sync(userId)).catch(() => {})
    return queue
}
