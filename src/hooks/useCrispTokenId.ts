import { useState, useEffect } from 'react'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useAuth } from '@/context/authContext'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { resetCrispProxySessions } from '@/utils/crisp'
import { isCapacitor } from '@/utils/capacitor'

/** How many times to retry the token fetch before giving up for this mount. */
const MAX_ATTEMPTS = 3

/**
 * Fetch the current user's Crisp session token from the API.
 *
 * The token binds a browser to a Crisp contact, so whoever holds it can read
 * and post in that user's support conversation. It must therefore be
 * unguessable and issued only to the authenticated user. The API derives it
 * from the caller's auth token with a server-only secret; the browser never
 * sees the secret. It used to be computed here from a shipped salt plus the
 * userId, which let anyone reproduce anyone's token.
 *
 * The route echoes the userId it derived the token from. We check it against the
 * account we are fetching for and discard a mismatch, so a stale auth token
 * (shared-device account switch) can never bind the widget to the wrong user.
 *
 * @see https://docs.crisp.chat/guides/chatbox-sdks/web-sdk/session-continuity/
 */
type CrispTokenFailure = 'http_error' | 'user_mismatch' | 'invalid_response' | 'request_failed'
type CrispTokenResult = { tokenId: string } | { failure: CrispTokenFailure; httpStatus?: number }

const crispTokenPayloadDecoder = customDecoder<{ crispTokenId?: unknown; userId?: unknown }>(
    'GET /user/crisp-token',
    (body) =>
        body && typeof body === 'object' && !Array.isArray(body)
            ? (body as { crispTokenId?: unknown; userId?: unknown })
            : null
)

async function fetchCrispToken(expectedUserId: string): Promise<CrispTokenResult> {
    const res = await apiFetch('/user/crisp-token')
    if (!res.ok) return { failure: 'http_error', httpStatus: res.status }
    const decoded = await decodeApiResponse(res, crispTokenPayloadDecoder, {
        route: '/user/crisp-token',
        method: 'GET',
        fallbackMessage: 'Invalid Crisp token response',
    })
    if (!decoded.ok) return { failure: 'invalid_response' }
    if (decoded.data.userId !== expectedUserId) return { failure: 'user_mismatch' }
    return typeof decoded.data.crispTokenId === 'string'
        ? { tokenId: decoded.data.crispTokenId }
        : { failure: 'invalid_response' }
}

// In-memory cache so the token is available synchronously after the first fetch,
// preventing an undefined→resolved state change that would cause iframe reloads.
type CachedCrispToken = { tokenId: string; email: string | null }
const tokenCache = new Map<string, CachedCrispToken>()

/** Drop a token after the API rotates it; the next render must refetch. */
export function invalidateCrispTokenId(userId: string): void {
    tokenCache.delete(userId)
}

/**
 * Hook that returns a stable Crisp token ID for the current user.
 * Returns undefined when not authenticated or before the token resolves.
 */
export function useCrispTokenId(): string | undefined {
    const { userId, user } = useAuth()
    const email = user?.user.email ?? null
    const initial = userId ? tokenCache.get(userId) : undefined
    const [tokenId, setTokenId] = useState<string | undefined>(initial?.email === email ? initial.tokenId : undefined)

    // Refuse the cached bearer synchronously when the profile mailbox changes.
    // Effects run after commit; returning the old token for even one render lets
    // SupportDrawer publish the new email to the former Crisp conversation.
    const current = userId ? tokenCache.get(userId) : undefined
    const visibleToken = current?.email === email && current.tokenId === tokenId ? tokenId : undefined

    useEffect(() => {
        if (!userId) {
            setTokenId(undefined)
            return
        }

        // Reset to THIS user's cached token (or undefined) before any fetch, so an
        // account switch never leaves the previous user's token in state while the
        // new user's token is still loading.
        const cached = tokenCache.get(userId)
        if (cached?.email === email) {
            setTokenId(cached.tokenId)
            return
        }

        let cancelled = false
        ;(async () => {
            // Native Crisp can restore a device-local conversation after a cold
            // process start, while this in-memory cache starts empty. Reset once
            // before the first authenticated native bind as well as on a known
            // email/cache mismatch, then fetch the current server-issued token.
            if (cached || isCapacitor()) {
                tokenCache.delete(userId)
                setTokenId(undefined)
                // Unbind the local SDK before a fresh token can carry the new
                // mailbox. This also covers another device changing the profile:
                // the next /users/me refresh makes the email snapshot mismatch.
                await resetCrispProxySessions()
                if (cancelled) return
            }
            let result: CrispTokenResult | undefined
            for (let attempt = 0; attempt < MAX_ATTEMPTS && !cancelled; attempt++) {
                if (attempt > 0) {
                    await new Promise((resolve) => setTimeout(resolve, 300 * attempt))
                    if (cancelled) return
                }
                result = await fetchCrispToken(userId).catch((): CrispTokenResult => ({ failure: 'request_failed' }))
                if (cancelled) return
                if ('tokenId' in result) {
                    tokenCache.set(userId, { tokenId: result.tokenId, email })
                    setTokenId(result.tokenId)
                    return
                }
            }
            // Support stays on its loader without a token, and no screen says why.
            if (result && 'failure' in result) {
                posthog.capture(ANALYTICS_EVENTS.SUPPORT_CHAT_TOKEN_FAILED, {
                    reason: result.failure,
                    http_status: result.httpStatus ?? null,
                })
            }
        })().catch((error) => {
            // Keep the token unavailable when a native reset fails. A later
            // mount may retry, but this render must never pair the replacement
            // mailbox with the former device-local support session.
            if (cancelled) return
            console.debug('[Crisp] session rotation failed:', error)
            posthog.capture(ANALYTICS_EVENTS.SUPPORT_CHAT_TOKEN_FAILED, { reason: 'session_reset_failed' })
        })

        return () => {
            cancelled = true
        }
    }, [userId, email])

    return visibleToken
}
