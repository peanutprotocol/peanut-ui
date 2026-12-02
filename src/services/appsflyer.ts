import { Capacitor } from '@capacitor/core'
import { fetchEdgeCountry } from '@/features/setup/country-signals'
import { hasNativeSession } from '@/utils/auth-token'
import { EEA_ISO2 } from '@/utils/bridge-terms.utils'
import { isAndroidNative } from '@/utils/capacitor'
import { isAnalyticsCaptureBuild } from '@/utils/posthog-setup'

/*
 * AppsFlyer install and activation measurement, Android only (TASK-25637).
 * Spec and rulings: mono projects/performance-marketing/appsflyer-sdk-2026-12/SPEC.md.
 * Events carry no properties. Later milestones count only for an account that
 * signed up on this device with this build: the server facts are true for every
 * existing account, which would otherwise send them all on update.
 */

const SIGN_UP_EVENT = 'af_complete_registration'
type MilestoneEvent = 'identity_verified' | 'account_ready' | 'account_activated'

const STARTED_KEY = 'peanut.appsflyer.started'
const signedUpKey = (userId: string) => `peanut.appsflyer.signed-up.${userId}`
const sentKey = (eventName: string, userId: string) => `peanut.appsflyer.sent.${eventName}.${userId}`

// The SDK does not start in the UK, the EEA (with the EU regions that have their own code) or Switzerland.
const BLOCKED_COUNTRIES = new Set([...EEA_ISO2, 'GB', 'CH', 'AX', 'GF', 'GP', 'MQ', 'RE', 'YT', 'MF'])

let started: Promise<boolean> | null = null
// Claimed before the first await, so two calls for the same event in one launch send it once.
const claimed = new Set<string>()

const preferences = async () => (await import('@capacitor/preferences')).Preferences
const appsFlyer = async () => (await import('appsflyer-capacitor-plugin')).AppsFlyer
const pluginReady = () => isAndroidNative() && Capacitor.isPluginAvailable('AppsFlyerPlugin')

async function allowed(): Promise<boolean> {
    if (!pluginReady() || !isAnalyticsCaptureBuild()) return false
    const country = await fetchEdgeCountry()
    return !!country && !BLOCKED_COUNTRIES.has(country)
}

/** Starts the SDK once per launch when the gate allows it; resolves to whether it runs, once start() is done. */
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
            await new Promise((resolve, reject) => {
                AppsFlyer.registerSessionReadyListener(() => void AppsFlyer.start().then(resolve, reject)).catch(reject)
            })
            await Preferences.set({ key: STARTED_KEY, value: '1' })
            return true
        } catch {
            return false
        }
    })()
    return started
}

async function sendOnce(eventName: string, userId: string): Promise<void> {
    const key = sentKey(eventName, userId)
    if (claimed.has(key) || !pluginReady()) return
    claimed.add(key)
    try {
        const Preferences = await preferences()
        // Written before the gate: a sign-up on a launch the gate stops still counts the account's later milestones.
        if (eventName === SIGN_UP_EVENT) await Preferences.set({ key: signedUpKey(userId), value: '1' })
        if (!(await startAppsFlyer())) return
        if (!(await Preferences.get({ key: signedUpKey(userId) })).value) return
        if ((await Preferences.get({ key })).value) return
        await Preferences.set({ key, value: '1' })
        // Not awaited: the native await lane would hold the caller on a network round trip.
        void (await appsFlyer()).logEvent({ eventName, awaitResponse: false }).catch(() => {})
    } catch {}
}

export const logSignUp = (userId: string) => sendOnce(SIGN_UP_EVENT, userId)
export const logMilestone = (eventName: MilestoneEvent, userId: string) => sendOnce(eventName, userId)
