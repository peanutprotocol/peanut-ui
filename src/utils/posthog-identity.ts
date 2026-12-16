import posthog from 'posthog-js'
import { markDeviceHadAccount } from '@/utils/returning-device'

// A hash of the last user id and person properties sent. Persisted because
// posthog-js only remembers its own last $set in memory, so every app open
// used to send a fresh $set. Only the hash is stored: the properties are a
// profile (username, KYC status, rails), and the next user of the browser
// must not read them. Cleared on logout.
const SENT_PERSON_PROPERTIES_KEY = 'posthog-person-properties-sent'
const SENT_DEVICE_IDENTITY_KEY = 'posthog-device-identity-sent'
const SENT_BROWSER_OVERRIDE_KEY = 'posthog-browser-override-sent'

/** FNV-1a: a comparison fingerprint, not a security boundary. */
function fingerprint(value: string): string {
    let hash = 0x811c9dc5
    for (let i = 0; i < value.length; i++) {
        hash ^= value.charCodeAt(i)
        hash = Math.imul(hash, 0x01000193)
    }
    return (hash >>> 0).toString(36)
}

function readSent(key: string): string | null {
    try {
        return localStorage.getItem(key)
    } catch {
        return null
    }
}

function writeSent(key: string, value: string): void {
    try {
        localStorage.setItem(key, value)
    } catch {}
}

/**
 * Identifies the signed-in user in PostHog without re-sending what PostHog
 * already has.
 *
 * `identify` runs only when the PostHog distinct id is not this user yet (the
 * first login on a device, or the next login after a logout reset). For a user
 * who is already identified, person properties go out as one `$set` only when
 * they differ from the last ones sent from this device.
 */
export function identifyAnalyticsUser(userId: string, properties: Record<string, unknown>): void {
    // Keep anonymous device history through logout, even when identification is deduped.
    markDeviceHadAccount()
    const sent = fingerprint(`${userId}:${JSON.stringify(properties)}`)
    if (posthog.get_distinct_id() !== userId) {
        posthog.identify(userId, properties)
    } else if (readSent(SENT_PERSON_PROPERTIES_KEY) !== sent) {
        posthog.setPersonProperties(properties)
    } else {
        return
    }
    writeSent(SENT_PERSON_PROPERTIES_KEY, sent)
}

function setDedupedPersonProperties(storageKey: string, properties: Record<string, unknown>): void {
    if (typeof posthog._isIdentified !== 'function' || !posthog._isIdentified()) return
    const distinctId = typeof posthog.get_distinct_id === 'function' ? posthog.get_distinct_id() : ''
    const sent = fingerprint(`${distinctId}:${JSON.stringify(properties)}`)
    if (readSent(storageKey) === sent) return
    posthog.setPersonProperties(properties)
    writeSent(storageKey, sent)
}

/**
 * Sends device identity as person properties (`$set`) only when the user is
 * identified and the payload changed since the last send for this distinct id.
 * Avoids emitting a redundant `$set` on every cold open.
 */
export function setDeviceIdentityPersonProperties(identity: Record<string, unknown>): void {
    setDedupedPersonProperties(SENT_DEVICE_IDENTITY_KEY, identity)
}

/**
 * Sends a browser override person property (e.g. Brave) only when the user is
 * already identified and the value has not been sent for this distinct id.
 * Prevents anonymous Brave visitors from being promoted to identified profiles
 * and avoids firing `$set` on every page load (TASK-26079).
 */
export function setBrowserOverridePersonProperty(browserOverride: string): void {
    setDedupedPersonProperties(SENT_BROWSER_OVERRIDE_KEY, { browser_override: browserOverride })
}

/** Forget what was sent for the signed-in user. Call on logout, next to posthog.reset(). */
export function clearAnalyticsIdentity(): void {
    try {
        localStorage.removeItem(SENT_PERSON_PROPERTIES_KEY)
        localStorage.removeItem(SENT_DEVICE_IDENTITY_KEY)
        localStorage.removeItem(SENT_BROWSER_OVERRIDE_KEY)
    } catch {}
}
