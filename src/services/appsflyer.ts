import { Capacitor } from '@capacitor/core'
import { fetchEdgeCountry } from '@/features/setup/country-signals'
import { hasNativeSession } from '@/utils/auth-token'
import { isAndroidNative } from '@/utils/capacitor'
import { isAnalyticsCaptureBuild } from '@/utils/posthog-setup'

/*
 * AppsFlyer install and activation measurement, Android only (TASK-25637).
 * Spec and rulings: mono projects/performance-marketing/appsflyer-sdk-2026-12/SPEC.md.
 * Events carry no properties. Later milestones count only for an account that
 * signed up on this device with this build: the server facts are true for every
 * existing account, which would otherwise send them all on update.
 */

export const SIGN_UP_EVENT = 'af_complete_registration'
export type MilestoneEvent = 'identity_verified' | 'account_ready' | 'account_activated'

// Read on every launch: whether stop() persists across launches is unverified.
const SHARING_KEY = 'peanut.appsflyer.sharing'
const STARTED_KEY = 'peanut.appsflyer.started'
const signedUpKey = (userId: string) => `peanut.appsflyer.signed-up.${userId}`
const sentKey = (eventName: string, userId: string) => `peanut.appsflyer.sent.${eventName}.${userId}`

// The SDK does not start in the UK, the EEA (with the EU regions that have their own code) or Switzerland.
const BLOCKED_COUNTRIES = new Set(
    (
        'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE ' +
        'IS LI NO GB CH AX GF GP MQ RE YT MF'
    ).split(' ')
)

let started: Promise<boolean> | null = null

const preferences = async () => (await import('@capacitor/preferences')).Preferences
const appsFlyer = async () => (await import('appsflyer-capacitor-plugin')).AppsFlyer
const pluginReady = () => isAndroidNative() && Capacitor.isPluginAvailable('AppsFlyerPlugin')

async function allowed(): Promise<boolean> {
    if (!pluginReady() || !isAnalyticsCaptureBuild()) return false
    if ((await (await preferences()).get({ key: SHARING_KEY })).value === 'off') return false
    const country = await fetchEdgeCountry()
    return !!country && !BLOCKED_COUNTRIES.has(country)
}

/** Starts the SDK once per launch when the gate allows it; resolves to whether it runs. */
export function startAppsFlyer(): Promise<boolean> {
    started ??= (async () => {
        try {
            const devKey = process.env.NEXT_PUBLIC_APPSFLYER_DEV_KEY
            if (!devKey || !(await allowed())) return false
            const [AppsFlyer, Preferences] = await Promise.all([appsFlyer(), preferences()])
            const firstStart = !(await Preferences.get({ key: STARTED_KEY })).value
            await AppsFlyer.init({ devKey })
            await AppsFlyer.setCollectAndroidID({ isCollect: false })
            await AppsFlyer.disableAppSetId()
            // A session on the first start means an existing user updated the app, not a new install.
            if (firstStart && (await hasNativeSession())) await AppsFlyer.setIsUpdate({ isUpdate: true })
            await AppsFlyer.registerSessionReadyListener(() => void AppsFlyer.start().catch(() => {}))
            await Preferences.set({ key: STARTED_KEY, value: '1' })
            return true
        } catch {
            return false
        }
    })()
    return started
}

async function sendOnce(eventName: string, userId: string): Promise<void> {
    try {
        if (!(await startAppsFlyer())) return
        const Preferences = await preferences()
        if (eventName === SIGN_UP_EVENT) await Preferences.set({ key: signedUpKey(userId), value: '1' })
        else if (!(await Preferences.get({ key: signedUpKey(userId) })).value) return
        if ((await Preferences.get({ key: sentKey(eventName, userId) })).value) return
        await Preferences.set({ key: sentKey(eventName, userId), value: '1' })
        // Not awaited: the native await lane would hold the caller on a network round trip.
        void (await appsFlyer()).logEvent({ eventName, awaitResponse: false }).catch(() => {})
    } catch {}
}

export const logSignUp = (userId: string) => sendOnce(SIGN_UP_EVENT, userId)
export const logMilestone = (eventName: MilestoneEvent, userId: string) => sendOnce(eventName, userId)

/** The Settings switch "Share app activity with ad partners" (on by default). */
export async function setAdSharing(on: boolean): Promise<void> {
    try {
        await (await preferences()).set({ key: SHARING_KEY, value: on ? 'on' : 'off' })
        started = null
        if (!pluginReady()) return
        await (await appsFlyer()).stop({ shouldStop: !on })
        if (on) await startAppsFlyer()
    } catch {}
}
