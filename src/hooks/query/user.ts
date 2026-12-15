import { type IUserProfile } from '@/interfaces/interfaces'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useDeviceType } from '../useGetDeviceType'
import { USER } from '@/constants/query.consts'
import { apiFetch } from '@/utils/api-fetch'
import { clearAuthToken, getAuthToken, getClearEpoch, setAuthToken } from '@/utils/auth-token'
import { setSessionVerified } from '@/utils/verified-session'
import { isDemoMode } from '@/utils/demo'
import { normalizeUserProfile, type UserProfileWire } from '@/utils/residence-profile'
import { parseUserProfile } from '@/services/user-profile'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { reportApiContractError } from '@/utils/api-contracts'
import { isRecord } from '@/utils/is-record'
import { pointerFragment } from '@/utils/json-shape'
import { DEMO_USER } from '@/constants/demo-data'
import { useHydrationSnapshot } from '@/utils/native-platform'
import { clearAccountQueries } from '@/utils/account-query-cache'
import { kycClientHeaders } from '@/utils/kyc-client-headers'

type RawUserProfileBody = { body: unknown }
const rawUserProfileBodyDecoder = customDecoder<RawUserProfileBody>('UserProfileRawBody', (body) => ({ body }))

const demoUserProfileDecoder = customDecoder<{ profile: IUserProfile | null }>('DemoUserProfile', (body) => {
    if (body === null) return { profile: null }
    return isRecord(body) ? { profile: body as unknown as IUserProfile } : null
})

// custom error class for backend errors (5xx) that should trigger retry
export class BackendError extends Error {
    status: number
    constructor(message: string, status: number) {
        super(message)
        this.name = 'BackendError'
        this.status = status
    }
}

export const useUserQuery = (dependsOn: boolean = true) => {
    const queryClient = useQueryClient()
    const demoMode = useHydrationSnapshot(isDemoMode, () => false)
    const { deviceType } = useDeviceType()

    const fetchUser = async ({ signal }: { signal: AbortSignal }): Promise<IUserProfile | null> => {
        // Demo mode: no backend/JWT/passkey — the synthetic user, read through
        // the demo /users/me handler so state the demo routes mutate (the
        // picked avatar, the celebration stamp) survives a refetch. Lazy
        // import keeps the demo module out of the main bundle (api-fetch
        // does the same).
        if (isDemoMode()) {
            const { demoRespond } = await import('@/utils/demo-api')
            const demoResponse = await demoRespond('/users/me')
            const decoded = await decodeApiResponse(demoResponse, demoUserProfileDecoder, {
                route: '/users/me',
                method: 'GET',
                fallbackMessage: 'The user profile has the wrong shape.',
            })
            if (!decoded.ok) return null
            setSessionVerified(Boolean(decoded.data.profile))
            return decoded.data.profile ? normalizeUserProfile(decoded.data.profile) : null
        }

        const epochAtRequest = getClearEpoch()
        const tokenAtRequest = getAuthToken()
        const previousUserId = queryClient.getQueryData<IUserProfile | null>([USER])?.user.userId
        const userResponse = await apiFetch('/users/me', {
            method: 'GET',
            signal,
            headers: { 'x-residence-format': 'compact', ...kycClientHeaders() },
        })
        const assertCurrentSession = () => {
            if (signal.aborted || getClearEpoch() !== epochAtRequest || getAuthToken() !== tokenAtRequest) {
                throw new Error('Session changed while fetching user')
            }
        }
        assertCurrentSession()
        if (userResponse.ok) {
            const decodedBody = await decodeApiResponse(userResponse, rawUserProfileBodyDecoder, {
                route: '/users/me',
                method: 'GET',
                fallbackMessage: 'The user profile has the wrong shape.',
            })

            assertCurrentSession()

            if (!decodedBody.ok) {
                throw new BackendError('The user profile has the wrong shape.', userResponse.status)
            }
            const body: unknown = decodedBody.data.body

            // A malformed profile is a failed read, never a user with missing fields: the cached
            // profile stays, or the app shows its retry screen. Its token is not trusted either.
            const profile = body === null ? null : parseUserProfile(body)
            if (profile && !profile.ok) {
                reportApiContractError('/users/me', 'GET', pointerFragment(profile.pointer), userResponse.status)
                throw new BackendError('The user profile has the wrong shape.', userResponse.status)
            }
            const payload: (UserProfileWire & { token?: string }) | null = profile?.ok ? profile.value : null

            if (previousUserId && payload?.user.userId && previousUserId !== payload.user.userId)
                clearAccountQueries(queryClient)

            // Sliding refresh: backend re-mints once the JWT is a day old and
            // ships the new one alongside the user payload. Swap it in
            // client-side so active users never hit the 7d idle logout.
            // Strip `token` unconditionally so auth state never leaks into the
            // user store, even if the backend ever sends a falsy value.
            // epoch guard: if logout cleared the session while this request
            // was in flight, re-persisting the refreshed token would resurrect
            // it (Android stuck-splash loop) — drop it instead.
            if (payload && 'token' in payload) {
                if (payload.token && getClearEpoch() === epochAtRequest) setAuthToken(payload.token)
                delete payload.token
            }

            setSessionVerified(Boolean(payload))
            if (payload) {
                // Was: hitUserMetric(userData.user.userId, 'login', ...) → POST /users/:id/metrics/login.
                // DB `user_metrics` table deprecated 2026-04-24; analytics is PostHog's job.
                posthog.capture(ANALYTICS_EVENTS.LOGIN, {
                    deviceType,
                })
            }
            return payload ? normalizeUserProfile(payload) : null
        }

        // 401 (expired/invalid JWT) and 404 (user no longer exists — e.g. local
        // DB re-seeded out from under a stale cookie) both mean the JWT is
        // irrecoverable. Wipe the token so the next render escapes to /setup
        // instead of looping on the same dead JWT.
        // await: the native Preferences.remove must be dispatched before the
        // redirect-to-/setup teardown, or the dead JWT survives into the next
        // cold start and re-enters the home→401→setup loop.
        let invalidIdentifier = false
        if (userResponse.status === 400) {
            const errorResult = await decodeApiResponse(userResponse, rawUserProfileBodyDecoder, {
                route: '/users/me',
                method: 'GET',
                fallbackMessage: 'Backend error fetching user',
            })
            invalidIdentifier =
                !errorResult.ok &&
                errorResult.kind === 'http' &&
                isRecord(errorResult.body) &&
                errorResult.body.error === 'Invalid user identifier format'
        }
        if (userResponse.status === 401 || userResponse.status === 404 || invalidIdentifier) {
            assertCurrentSession()
            // A login that completed while this request was in flight stored a
            // fresh token (passkey sheet blur → refetchOnWindowFocus race). A
            // stale 401 for the OLD token must not wipe it or null the user —
            // throw so tanstack retries with the new token instead.
            if (getAuthToken() !== tokenAtRequest) {
                throw new Error('auth token rotated mid-request')
            }
            clearAccountQueries(queryClient)
            setSessionVerified(false)
            await clearAuthToken()
            return null
        }

        // Unexpected HTTP errors do not establish that the session ended.
        // Reject the refresh so the previous profile stays in the cache.
        console.error('Backend error fetching user:', userResponse.status)
        throw new BackendError('Backend error fetching user', userResponse.status)
    }

    return useQuery({
        queryKey: [USER],
        queryFn: fetchUser,
        retry: (failureCount, error) => {
            // Retrying immediately would extend the rate-limit incident.
            if (error instanceof BackendError && error.status === 429) return false
            // retry all errors (5xx, network timeouts, connection failures) up to 2 times
            // previously only BackendError (5xx) was retried, meaning a single network
            // blip would instantly show the BackendErrorScreen with zero retries
            return failureCount < 2
        },
        retryDelay: 1000,
        enabled: dependsOn,
        staleTime: 5 * 60 * 1000,
        gcTime: 10 * 60 * 1000,
        refetchOnMount: true,
        refetchOnWindowFocus: true,
        // Demo mode: seed the synthetic user synchronously so `user` is never
        // null on first render — prevents the protected-route layout racing a
        // /setup redirect before the query settles. (Was the redux user
        // slice's initialState seed — TASK-21462.)
        placeholderData: demoMode ? DEMO_USER : undefined,
    })
}
