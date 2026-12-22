/**
 * Cookie read/write and same-origin redirect sanitising.
 *
 * Kept apart from `general.utils` so the handful of modules that need only
 * these — deep-link handling, deferred links — don't pull that module's chain
 * and token catalogs (189 KB of JSON) into their bundle. `general.utils`
 * re-exports them, so existing importers are unaffected.
 */
import * as Sentry from '@/utils/sentry-lazy'
export function jsonStringify(data: unknown): string {
    return JSON.stringify(data, (_key, value) => {
        if ('bigint' === typeof value) {
            return {
                '@type': 'BigInt',
                value: value.toString(),
            }
        }
        return value
    })
}

export function jsonParse<T = ReturnType<typeof JSON.parse>>(data: string): T {
    return JSON.parse(data, (_key, value) => {
        if (value && typeof value === 'object' && value['@type'] === 'BigInt') {
            return BigInt(value.value)
        }
        return value
    })
}

export const saveToCookie = (key: string, data: unknown, expiryDays?: number) => {
    if (typeof document === 'undefined') return
    try {
        // Convert the data to a string before storing it in cookies
        const serializedData = jsonStringify(data)

        let cookieString = `${key}=${encodeURIComponent(serializedData)}`

        if (expiryDays) {
            const expiryDate = new Date(new Date().getTime() + expiryDays * 24 * 60 * 60 * 1000)
            cookieString += `; expires=${expiryDate.toUTCString()}`
        }

        // Add default cookie attributes for security
        // Only add Secure flag in HTTPS contexts to avoid breaking local development
        const isSecure = typeof window !== 'undefined' && window.location.protocol === 'https:'
        cookieString += `; path=/; SameSite=Lax${isSecure ? '; Secure' : ''}`

        document.cookie = cookieString
        // Cookie values can contain invite/source context or other account
        // metadata. Keep diagnostics useful without copying the value into
        // browser logs, replay breadcrumbs, or support screenshots.
        console.log(`Saved ${key} to cookie`)
    } catch (error) {
        Sentry.captureException(error)
        console.error('Error saving to cookie:', error)
    }
}

export const getFromCookie = (key: string) => {
    if (typeof document === 'undefined') return
    try {
        const cookies = document.cookie.split(';')
        const targetCookie = cookies.find((cookie) => {
            const [cookieKey] = cookie.trim().split('=')
            return cookieKey === key
        })

        if (!targetCookie) {
            console.log(`No data found in cookie for ${key}`)
            return null
        }

        const [, ...cookieValueParts] = targetCookie.split('=')
        const cookieValue = cookieValueParts.join('=') // Handle cases where value contains '='
        const decodedValue = decodeURIComponent(cookieValue)

        const parsedData = jsonParse(decodedValue)
        console.log(`Retrieved ${key} from cookie`)
        return parsedData
    } catch (error) {
        Sentry.captureException(error)
        console.error('Error getting data from cookie:', error)
        return null
    }
}

export const sanitizeRedirectURL = (redirectUrl: string, browserOrigin?: string | null): string | null => {
    if (browserOrigin === null) return null
    try {
        const origin = browserOrigin ?? window.location.origin
        const u = new URL(redirectUrl, origin)
        if (u.origin !== origin || u.username || u.password) return null
        // A same-origin URL can normalize to //host (e.g. /.//host).
        // Router navigation reparses the path, so validate that representation too.
        const decodedPath = decodeURIComponent(u.pathname)
        if (!decodedPath.startsWith('/') || /^\/[\\/]/.test(decodedPath)) return null
        const reparsed = new URL(decodedPath, origin)
        if (reparsed.origin !== origin) return null
        // The native shell reserves these paths for itself and matches them decoded; no page lives there.
        // Decoding can reveal new `..` segments, so the resolved path is checked as well.
        if ([decodedPath, reparsed.pathname].some((path) => path.startsWith('/_capacitor_'))) return null
        return u.pathname + u.search + u.hash
    } catch {
        return null
    }
}
