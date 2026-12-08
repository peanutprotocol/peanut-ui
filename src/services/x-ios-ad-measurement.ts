import { customDecoder, decodeApiResponseOrThrow } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { isIOSNative } from '@/utils/capacitor'

/** The API enrolls an iOS account only in its first 7 days (api#2429 decideEnrollment). */
const ENROLLMENT_WINDOW_MS = 7 * 24 * 60 * 60_000
const ROUTE = 'PUT /users/me/ad-measurement'
const ENABLED = customDecoder(ROUTE, (body) =>
    typeof body === 'object' && body !== null && 'enabled' in body ? { enabled: body.enabled === true } : null
)

/**
 * iOS native only: enrolls a new account in X ad measurement, so its first own
 * deposit reaches X as PURCHASE with the hashed email (TASK-25637). The iOS app
 * has no install report; the API keeps a stored choice over a 'signup' enrollment,
 * so a repeat is harmless. Done once per user and install after the API answers
 * enabled; otherwise retried on a later launch (the server flag may still be off).
 */
export async function enrollIOSAdMeasurement(userId: string, accountCreatedAt: string, now = Date.now()) {
    if (!isIOSNative() || now - Date.parse(accountCreatedAt) > ENROLLMENT_WINDOW_MS) return
    try {
        const { Preferences } = await import('@capacitor/preferences')
        const key = `x-ad-measurement-ios:${userId}`
        if ((await Preferences.get({ key })).value) return
        const response = await apiFetch('/users/me/ad-measurement', {
            method: 'PUT',
            body: JSON.stringify({ enabled: true, source: 'signup', platform: 'IOS' }),
        })
        const { enabled } = await decodeApiResponseOrThrow(response, ENABLED, {
            route: ROUTE,
            fallbackMessage: 'Could not save the ad measurement choice',
        })
        if (enabled) await Preferences.set({ key, value: 'enrolled' })
    } catch {
        // Retried on a later launch.
    }
}
