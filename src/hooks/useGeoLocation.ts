'use client'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { getApiBaseUrl } from '@/utils/capacitor'
import { normalizeCountrySignal } from '@/utils/country-signal'
import { useHydrationSnapshot } from '@/utils/native-platform'
import { useEffect, useState } from 'react'

export type GeoLocationSource = 'edge' | 'ipapi'

const edgeCountryDecoder = customDecoder<{ country: string | null }>('GET /api/geo-country', (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    return { country: normalizeCountrySignal('country' in body ? (body as { country?: unknown }).country : null) }
})

// cache keys for session storage
const GEO_CACHE_KEY = 'user_geo_country_code'
const GEO_CACHE_SOURCE_KEY = 'user_geo_country_source'
const GEO_CACHE_TIMESTAMP_KEY = 'user_geo_country_code_timestamp'
const CACHE_DURATION = 24 * 60 * 60 * 1000 // 24 hours in milliseconds
// The lookup only sorts lists. Past this it answers "unknown", so no screen
// waits on a third party that has stopped answering (TASK-22967).
export const GEO_LOOKUP_TIMEOUT_MS = 3000

// in-memory cache to share across all hook instances in the same session
let memoryCache: { countryCode: string | null; source: GeoLocationSource | null; timestamp: number } | null = null

const parseCachedSource = (raw: string | null): GeoLocationSource | null =>
    raw === 'edge' || raw === 'ipapi' ? raw : null

/**
 * The in-memory hit, read during render so a warm cache paints the country on
 * the FIRST frame instead of flipping a select from its placeholder one frame
 * later. Deliberately NOT sessionStorage: this is also read during prerender,
 * where storage does not exist and a client-only value would desync hydration.
 * memoryCache is null on the server and on the first client render, so both
 * sides agree.
 */
const hasFreshMemoryCache = (): boolean => !!memoryCache && Date.now() - memoryCache.timestamp < CACHE_DURATION
const freshMemoryCountry = (): string | null => (hasFreshMemoryCache() ? memoryCache!.countryCode : null)
const freshMemorySource = (): GeoLocationSource | null => (hasFreshMemoryCache() ? memoryCache!.source : null)

/**
 * Resolves the caller's IP country, preferring our own `/api/geo-country` edge endpoint
 * and falling back to `ipapi.co` only if the edge endpoint does not return a valid country.
 * Caches result in sessionStorage and memory to avoid refetching on every mount.
 */
export const useGeoLocation = ({ enabled = true }: { enabled?: boolean } = {}) => {
    const initialCountry = useHydrationSnapshot(freshMemoryCountry, () => null)
    const initialSource = useHydrationSnapshot(freshMemorySource, () => null)
    const hasInitialCountry = useHydrationSnapshot(hasFreshMemoryCache, () => false)
    const [countryCode, setCountryCode] = useState<string | null>(initialCountry)
    const [source, setSource] = useState<GeoLocationSource | null>(initialSource)
    const [isLoading, setIsLoading] = useState(!hasInitialCountry)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (!enabled) return undefined
        const controller = new AbortController()
        let timedOut = false
        const timeout = setTimeout(() => {
            timedOut = true
            controller.abort()
        }, GEO_LOOKUP_TIMEOUT_MS)

        const saveCountry = (code: string, resolvedSource: GeoLocationSource) => {
            const timestamp = Date.now()
            setCountryCode(code)
            setSource(resolvedSource)
            sessionStorage.setItem(GEO_CACHE_KEY, code)
            sessionStorage.setItem(GEO_CACHE_SOURCE_KEY, resolvedSource)
            sessionStorage.setItem(GEO_CACHE_TIMESTAMP_KEY, timestamp.toString())
            memoryCache = { countryCode: code, source: resolvedSource, timestamp }
        }

        const fetchCountry = async () => {
            try {
                // check memory cache first (fastest)
                if (hasFreshMemoryCache()) {
                    setCountryCode(memoryCache!.countryCode)
                    setSource(memoryCache!.source)
                    setIsLoading(false)
                    return
                }

                // check sessionStorage cache (survives component unmount/remount)
                const cachedCode = normalizeCountrySignal(sessionStorage.getItem(GEO_CACHE_KEY))
                const cachedTimestamp = sessionStorage.getItem(GEO_CACHE_TIMESTAMP_KEY)

                if (cachedCode && cachedTimestamp) {
                    const timestamp = parseInt(cachedTimestamp, 10)
                    if (Date.now() - timestamp < CACHE_DURATION) {
                        const cachedSource = parseCachedSource(sessionStorage.getItem(GEO_CACHE_SOURCE_KEY))
                        setCountryCode(cachedCode)
                        setSource(cachedSource)
                        memoryCache = { countryCode: cachedCode, source: cachedSource, timestamp }
                        setIsLoading(false)
                        return
                    }
                }

                // Prefer first-party edge country before falling back to ipapi.co.
                let edgeError: unknown = null
                try {
                    const edgeResponse = await fetch(`${getApiBaseUrl()}/api/geo-country`, {
                        signal: controller.signal,
                        credentials: 'omit',
                        cache: 'no-store',
                    })
                    if (edgeResponse.ok) {
                        const contentType = edgeResponse.headers?.get?.('content-type') ?? ''
                        let edgeCountry: string | null = null
                        if (
                            typeof edgeResponse.json === 'function' &&
                            (!edgeResponse.headers || contentType.includes('application/json'))
                        ) {
                            const decoded = await decodeApiResponse(edgeResponse, edgeCountryDecoder, {
                                route: '/api/geo-country',
                                method: 'GET',
                                fallbackMessage: 'Invalid geo-country response',
                            })
                            edgeCountry = decoded.ok ? decoded.data.country : null
                        } else if (typeof edgeResponse.json !== 'function' && typeof edgeResponse.text === 'function') {
                            edgeCountry = normalizeCountrySignal(await edgeResponse.text())
                        }
                        if (edgeCountry) {
                            saveCountry(edgeCountry, 'edge')
                            return
                        }
                    }
                } catch (err) {
                    edgeError = err
                }

                if (controller.signal.aborted) {
                    throw edgeError instanceof Error ? edgeError : new Error('Failed to fetch country')
                }

                const fallbackResponse = await fetch('https://ipapi.co/country', { signal: controller.signal })
                if (!fallbackResponse.ok) {
                    throw new Error('Failed to fetch country')
                }
                const fallbackCountry = normalizeCountrySignal(await fallbackResponse.text())
                if (!fallbackCountry) {
                    throw new Error('Invalid country response')
                }
                saveCountry(fallbackCountry, 'ipapi')
            } catch (err) {
                // A timed-out lookup is remembered as "unknown" for this session
                // (memory only), so the next mount does not wait another 3 s.
                if (timedOut) memoryCache = { countryCode: null, source: null, timestamp: Date.now() }
                setError(err instanceof Error ? err.message : String(err))
            } finally {
                clearTimeout(timeout)
                setIsLoading(false)
            }
        }

        fetchCountry()
        return () => {
            clearTimeout(timeout)
            controller.abort()
        }
    }, [enabled])

    return { countryCode, source, isLoading, error }
}
