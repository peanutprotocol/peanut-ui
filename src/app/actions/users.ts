import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { type ApiUser } from '@/services/users'
import { type AddBankAccountPayload, type UpdateUserResult } from './types/users.types'
import { type CounterpartyUser } from '@/interfaces/interfaces'
import { type ContactsResponse } from '@/interfaces/interfaces'
import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse, openApiDecoder } from '@/utils/api-decode'
import { isRecord } from '@/utils/is-record'
import { kycClientHeaders } from '@/utils/kyc-client-headers'
import { requestWithStepUp, STEP_UP_HEADER, withStepUpHeader } from '@/services/step-up'

const apiUserDecoder = customDecoder<ApiUser>('UpdateUserResponse', (body) =>
    isRecord(body) ? (body as unknown as ApiUser) : null
)

const emailChangeOkDecoder = openApiDecoder('POST /users/email-change')

const addedBankAccountDecoder = customDecoder<AddedBankAccount>('AddedBankAccount', (body) =>
    isRecord(body) && typeof body.id === 'string' && typeof body.type === 'string' && isRecord(body.details)
        ? (body as unknown as AddedBankAccount)
        : null
)

const counterpartyUserDecoder = customDecoder<CounterpartyUser>('CounterpartyUser', (body) =>
    isRecord(body) && typeof body.userId === 'string' ? (body as unknown as CounterpartyUser) : null
)

const contactsResponseDecoder = customDecoder<ContactsResponse>('ContactsResponse', (body) =>
    isRecord(body) &&
    Array.isArray(body.contacts) &&
    typeof body.total === 'number' &&
    Number.isFinite(body.total) &&
    typeof body.hasMore === 'boolean'
        ? (body as unknown as ContactsResponse)
        : null
)

const bridgeTosLinkDecoder = customDecoder<{ tosLink: string }>('BridgeTosLink', (body) =>
    isRecord(body) && typeof body.tosLink === 'string' && body.tosLink.length > 0 ? { tosLink: body.tosLink } : null
)

const bridgeTosConfirmDecoder = customDecoder<{ accepted: boolean }>('BridgeTosConfirm', (body) =>
    isRecord(body) && typeof body.accepted === 'boolean' ? { accepted: body.accepted } : null
)
const bridgeTermsAcceptDecoder = openApiDecoder('POST /users/kyc/bridge-terms')

export const updateUserById = async (payload: Record<string, unknown>): Promise<UpdateUserResult<ApiUser>> => {
    try {
        const requiresEmailStepUp = typeof payload.emailVerificationCode === 'string'
        const response = await serverFetch('/update-user', {
            method: 'POST',
            body: JSON.stringify(payload),
            // Setting the same fields twice is safe. A step-up proof may be
            // single-use, so a request that carries one is not resent.
            idempotent: !requiresEmailStepUp,
            ...(requiresEmailStepUp ? { headers: await withStepUpHeader({}) } : {}),
        })

        // A gateway error page is not JSON; its status still says what failed.
        const decoded = await decodeApiResponse(response, apiUserDecoder, {
            route: '/update-user',
            method: 'POST',
            fallbackMessage: 'Failed to update user',
        })
        if (!decoded.ok) {
            if (decoded.kind === 'http') {
                const body = isRecord(decoded.body) ? decoded.body : null
                return {
                    error:
                        (typeof body?.message === 'string' && body.message) ||
                        (typeof body?.error === 'string' && body.error) ||
                        'Failed to update user',
                    ...(typeof body?.code === 'string' && { code: body.code }),
                    failureKind: 'http',
                    status: response.status,
                }
            }
            return { error: 'Invalid response from the server', failureKind: 'other' }
        }
        return { data: decoded.data }
    } catch (e) {
        return {
            error: e instanceof Error ? e.message : 'An unexpected error occurred',
            failureKind: isRequestFailure(e) ? 'network' : 'other',
        }
    }
}

/** fetchWithSentry's errors for a request that got no response: a rejected fetch or a timeout. */
const isRequestFailure = (e: unknown): boolean =>
    e instanceof Error && (e.name === 'ServiceUnavailableError' || e.name === 'ConnectionTimeoutError')

export const requestEmailChange = async (
    email: string
): Promise<{ error?: string; code?: string; status?: number }> => {
    const response = await serverFetch('/users/email-change', {
        method: 'POST',
        body: JSON.stringify({ email }),
        headers: await withStepUpHeader({}),
    })
    const decoded = await decodeApiResponse(response, emailChangeOkDecoder, {
        route: '/users/email-change',
        method: 'POST',
        fallbackMessage: 'Could not send verification code',
    })
    if (decoded.ok && decoded.data.success) return {}
    if (decoded.ok) {
        return { error: 'Could not send verification code', status: response.status }
    }
    const body = decoded.kind === 'http' && isRecord(decoded.body) ? decoded.body : null
    return {
        error: (typeof body?.error === 'string' && body.error) || decoded.error || 'Could not send verification code',
        ...(typeof body?.code === 'string' && { code: body.code }),
        status: response.status,
    }
}

// shape of the account returned by POST /users/accounts, as consumed by callers
export interface AddedBankAccount {
    id: string
    type: string
    identifier?: string
    bridgeAccountId?: string
    bic?: string
    routingNumber?: string
    sortCode?: string
    firstName?: string
    lastName?: string
    details: { accountOwnerName?: string; countryCode?: string }
}

export const addBankAccount = async (
    payload: AddBankAccountPayload
): Promise<{ data?: AddedBankAccount; error?: string }> => {
    try {
        const response = await requestWithStepUp((proof) =>
            serverFetch('/users/accounts', {
                method: 'POST',
                body: JSON.stringify(payload),
                headers: { [STEP_UP_HEADER]: proof },
            })
        )

        const decoded = await decodeApiResponse(response, addedBankAccountDecoder, {
            route: '/users/accounts',
            method: 'POST',
            fallbackMessage: `Failed to add bank account with status: ${response.status}`,
        })
        if (!decoded.ok) {
            if (decoded.kind === 'http') {
                const body = isRecord(decoded.body) ? decoded.body : null
                return {
                    error:
                        (typeof body?.userMessage === 'string' && body.userMessage) ||
                        (typeof body?.message === 'string' && body.message) ||
                        (typeof body?.error === 'string' && body.error) ||
                        `Failed to add bank account with status: ${response.status}`,
                }
            }
            return { error: decoded.error }
        }
        return { data: decoded.data }
    } catch (e) {
        return { error: e instanceof Error ? e.message : 'An unexpected error occurred' }
    }
}

export async function getUserById(userId: string): Promise<CounterpartyUser | null> {
    // Strip CRLF before logging so a hostile userId can't forge new log entries
    // (CodeQL js/log-injection + js/tainted-format-string).
    const safeUserId = String(userId).replace(/[\r\n]/g, '')
    try {
        const response = await serverFetch(`/users/${userId}`, {
            method: 'GET',
        })

        const decoded = await decodeApiResponse(response, counterpartyUserDecoder, {
            route: '/users/:userId',
            method: 'GET',
            fallbackMessage: 'Failed to fetch user',
        })
        if (!decoded.ok) {
            console.error(`Failed to fetch user ${safeUserId}:`, decoded.kind === 'http' ? decoded.body : decoded.error)
            return null
        }

        return decoded.data
    } catch (error) {
        console.error(`Error fetching user ${safeUserId}:`, error)
        return null
    }
}

export async function getContacts(params: {
    limit: number
    offset: number
    search?: string
}): Promise<{ data?: ContactsResponse; error?: string }> {
    try {
        const queryParams = new URLSearchParams({
            limit: params.limit.toString(),
            offset: params.offset.toString(),
        })

        // add search param if provided
        if (params.search?.trim()) {
            queryParams.append('search', params.search.trim())
        }

        const response = await serverFetch(`/users/contacts?${queryParams}`, {
            method: 'GET',
        })

        const decoded = await decodeApiResponse(response, contactsResponseDecoder, {
            route: '/users/contacts',
            method: 'GET',
            fallbackMessage: 'Failed to fetch contacts',
        })
        if (!decoded.ok) {
            if (decoded.kind === 'http') {
                const body = isRecord(decoded.body) ? decoded.body : null
                return {
                    error:
                        (typeof body?.message === 'string' && body.message) ||
                        (typeof body?.error === 'string' && body.error) ||
                        'Failed to fetch contacts',
                }
            }
            return { error: decoded.error }
        }

        return { data: decoded.data }
    } catch (e: unknown) {
        return { error: e instanceof Error ? e.message : 'An unexpected error occurred' }
    }
}

// fetch bridge ToS acceptance link for users with pending ToS
export const getBridgeTosLink = async (): Promise<{ data?: { tosLink: string }; error?: string }> => {
    let status: number | undefined
    try {
        const response = await serverFetch('/users/bridge-tos-link', {
            method: 'GET',
            offeredStep: { step: 'bridge_tos', family: 'bridge' },
            headers: kycClientHeaders(),
        })
        status = response.status
        const decoded = await decodeApiResponse(response, bridgeTosLinkDecoder, {
            route: '/users/bridge-tos-link',
            method: 'GET',
            fallbackMessage: 'Failed to fetch Bridge ToS link',
        })
        if (!decoded.ok) {
            if (response.status >= 500)
                Sentry.captureException(new Error('KYC terms request failed'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_open' },
                })
            const body = decoded.kind === 'http' && isRecord(decoded.body) ? decoded.body : null
            return { error: (typeof body?.error === 'string' && body.error) || 'Failed to fetch Bridge ToS link' }
        }
        return { data: decoded.data }
    } catch (e: unknown) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_open' } })
        return { error: e instanceof Error ? e.message : 'An unexpected error occurred' }
    }
}

/**
 * Record that the user accepted Bridge's Terms of Service and Privacy Policy on our own screen
 * (terms of service reliance, TASK-25694). The API sends the acceptance when it creates the Bridge
 * customer. `accepted: false` with `nothingToAccept` when the API records nothing: the residence has no
 * Bridge documents, or the customer exists already. The account then opens as before and Bridge's own
 * page asks for the terms.
 */
export const acceptBridgeTerms = async (): Promise<{ accepted: boolean; nothingToAccept?: true }> => {
    let status: number | undefined
    try {
        const response = await serverFetch('/users/kyc/bridge-terms', {
            method: 'POST',
            offeredStep: { step: 'bridge_tos', family: 'bridge', follows: ['residence_unknown', 'customer_exists'] },
            headers: kycClientHeaders(),
            body: JSON.stringify({}),
        })
        status = response.status
        const decoded = await decodeApiResponse(response, bridgeTermsAcceptDecoder, {
            route: '/users/kyc/bridge-terms',
            method: 'POST',
            fallbackMessage: 'Failed to record the Bridge terms acceptance',
        })
        if (decoded.ok) return { accepted: true }
        // 409: nothing to record. 404: an API from before the route; the account opens as before.
        if (response.status === 409 || response.status === 404) return { accepted: false, nothingToAccept: true }
        if (response.status >= 500)
            Sentry.captureException(new Error('KYC terms acceptance failed'), {
                tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_accept' },
            })
        return { accepted: false }
    } catch (e: unknown) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_accept' } })
        return { accepted: false }
    }
}

// confirm bridge ToS acceptance after user closes the ToS iframe
export const confirmBridgeTos = async (): Promise<{ data?: { accepted: boolean }; error?: string }> => {
    let status: number | undefined
    try {
        const response = await serverFetch('/users/bridge-tos-confirm', {
            method: 'POST',
            offeredStep: { step: 'bridge_tos', family: 'bridge' },
            headers: kycClientHeaders(),
            body: JSON.stringify({}),
        })
        status = response.status
        const decoded = await decodeApiResponse(response, bridgeTosConfirmDecoder, {
            route: '/users/bridge-tos-confirm',
            method: 'POST',
            fallbackMessage: 'Failed to confirm Bridge ToS',
        })
        if (!decoded.ok) {
            if (response.status >= 500)
                Sentry.captureException(new Error('KYC terms request failed'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_confirm' },
                })
            const body = decoded.kind === 'http' && isRecord(decoded.body) ? decoded.body : null
            return { error: (typeof body?.error === 'string' && body.error) || 'Failed to confirm Bridge ToS' }
        }
        return { data: decoded.data }
    } catch (e: unknown) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_confirm' } })
        return { error: e instanceof Error ? e.message : 'An unexpected error occurred' }
    }
}
