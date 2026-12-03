import { type AddBankAccountPayload } from './types/users.types'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'

/**
 * What the API returns to a guest for an account it created on the link
 * sender's Bridge customer. It never names the customer or the owner.
 */
export interface GuestClaimExternalAccount {
    id: string
    account_type: string
    currency?: string
    bank_name?: string
    last_4: string
}

export type GuestClaimRequestError = { error: string; code?: string; status?: number; source?: string }

const guestClaimExternalAccountDecoder = customDecoder<GuestClaimExternalAccount>(
    'GuestClaimExternalAccount',
    (body) => {
        if (
            !isRecord(body) ||
            typeof body.id !== 'string' ||
            typeof body.account_type !== 'string' ||
            typeof body.last_4 !== 'string'
        ) {
            return null
        }
        return body as unknown as GuestClaimExternalAccount
    }
)

/**
 * Add the guest's bank account for a send-link claim. The API resolves the
 * sender from the link; `signature` is the link key's signature over
 * guestBankAccountMessage(sendLinkPubKey).
 */
export async function createGuestClaimExternalAccount(
    sendLinkPubKey: string,
    signature: string,
    accountDetails: AddBankAccountPayload & { country: string }
): Promise<GuestClaimExternalAccount | GuestClaimRequestError> {
    try {
        const response = await serverFetch('/bridge/guest-claim/external-accounts', {
            method: 'POST',
            // bank details — keep them out of fetch telemetry
            redactTelemetry: true,
            // reuseOnError: a guest who retries with the same account gets it back instead of an error
            body: JSON.stringify({ ...accountDetails, reuseOnError: true, sendLinkPubKey, signature }),
        })

        const decoded = await decodeApiResponse(response, guestClaimExternalAccountDecoder, {
            route: '/bridge/guest-claim/external-accounts',
            method: 'POST',
            fallbackMessage: 'Failed to create external account.',
        })

        if (!decoded.ok) {
            const data = decoded.kind === 'http' && isRecord(decoded.body) ? decoded.body : null
            if (data?.code === 'invalid_parameters') {
                const source =
                    typeof data.source === 'string'
                        ? data.source
                        : isRecord(data.source) && typeof data.source.key === 'string'
                          ? data.source.key
                          : undefined
                return { error: typeof data.message === 'string' ? data.message : 'Invalid parameters', source }
            }
            if (decoded.kind === 'http') {
                return {
                    error:
                        (typeof data?.userMessage === 'string' && data.userMessage) ||
                        (typeof data?.error === 'string' && data.error) ||
                        'Failed to create external account.',
                    code: typeof data?.code === 'string' ? data.code : undefined,
                    status: response.status,
                }
            }
            return { error: decoded.error }
        }

        return decoded.data
    } catch (error) {
        console.error('Error creating external account for a guest claim:', error)
        if (error instanceof Error) {
            return { error: error.message }
        }
        return { error: 'An unexpected error occurred.' }
    }
}
