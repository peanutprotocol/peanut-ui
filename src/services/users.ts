import {
    PEANUT_WALLET_CHAIN,
    PEANUT_WALLET_TOKEN,
    PEANUT_WALLET_TOKEN_DECIMALS,
    PEANUT_WALLET_TOKEN_SYMBOL,
} from '@/constants/zerodev.consts'
import { AccountType } from '@/interfaces/interfaces'
import { type IAttachmentOptions } from '@/interfaces/attachment'
import { serverFetch } from '@/utils/api-fetch'
import * as peanutInterfaces from '@/interfaces/peanut-sdk-types'
import { chargesApi } from './charges'
import { type CreateChargeRequest, type TCharge } from './services.types'
import { BASE_URL } from '@/constants/general.consts'
import { ApiError, apiErrorFromResponse } from '@/services/api-error'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { reportApiContractError } from '@/utils/api-contracts'
import { isRecord } from '@/utils/is-record'
import { pointerFragment } from '@/utils/json-shape'
import { parsePublicProfile } from './public-profile'

const usernameCheckDecoder = customDecoder<{ found: boolean }>('UsernameCheck', (body) =>
    isRecord(body) && typeof body.found === 'boolean' ? { found: body.found } : null
)

const rawUnknownBodyDecoder = customDecoder<{ body: unknown }>('RawUsersBody', (body) => ({ body }))

const interactionStatusDecoder = customDecoder<Record<string, boolean>>('InteractionStatus', (body) => {
    if (!isRecord(body)) return null
    for (const v of Object.values(body)) {
        if (typeof v !== 'boolean') return null
    }
    return body as Record<string, boolean>
})

type ApiAccount = {
    identifier: string
    type: AccountType
}

export type ApiUser = {
    userId: string
    username: string
    accounts: ApiAccount[]
    fullName: string
    firstName: string
    lastName: string
    showFullName?: boolean
    /** Picked profile avatar, `basic.<slug>` / `badge.<CODE>.<slug>` / `letter.<a-z>`;
     *  null (or absent, on an older API) means the username-letter fallback. */
    avatarKey?: string | null
    totalUsdSentToCurrentUser: string
    totalUsdReceivedFromCurrentUser: string
    /**
     * Provider-agnostic identity-verified signal (BE-computed via
     * `computeIsVerified`). Replaces the raw `bridgeKycStatus`/`kycVerifications`
     * fields — the FE renders this directly as the "verified" badge.
     */
    isVerified: boolean
    /** App language of this user, for link previews (BCP 47). Absent on an older API; null when unknown. */
    initiatorLocale?: string | null
    badges?: Array<{
        code: string
        name: string
        description: string | null
        publicDescription?: string | null
        shareLine?: string
        iconUrl: string | null
        color?: string | null
        earnedAt?: string
        isActive?: boolean
    }>
}

/**
 * Account deletion was refused because the account still holds spendable funds.
 * `balanceUsd` is the server's live figure ("12.34"), or null if the response
 * omitted it.
 */
export class AccountHasBalanceError extends Error {
    constructor(public readonly balanceUsd: string | null) {
        super('ACCOUNT_HAS_BALANCE')
        this.name = 'AccountHasBalanceError'
    }
}

export type UsernameCheckResult =
    | { status: 'found' }
    | { status: 'not-found' }
    | { status: 'invalid' }
    | { status: 'rate-limited'; retryAfterSeconds: number }

export const usersApi = {
    checkUsername: async (username: string): Promise<UsernameCheckResult> => {
        const response = await serverFetch('/users/username/check', {
            method: 'POST',
            body: JSON.stringify({ username }),
        })
        if (response.status === 429) {
            const decoded = await decodeApiResponse(response, rawUnknownBodyDecoder, {
                route: '/users/username/check',
                method: 'POST',
                fallbackMessage: 'Failed to check username',
            })
            const body = !decoded.ok && decoded.kind === 'http' && isRecord(decoded.body) ? decoded.body : null
            return {
                status: 'rate-limited',
                retryAfterSeconds:
                    typeof body?.retryAfterSeconds === 'number'
                        ? body.retryAfterSeconds
                        : Number(response.headers.get('Retry-After')) || 1,
            }
        }
        if (response.status === 400) return { status: 'invalid' }
        if (!response.ok) throw new Error('Failed to check username')

        const decoded = await decodeApiResponse(response, usernameCheckDecoder, {
            route: '/users/username/check',
            method: 'POST',
            fallbackMessage: 'Failed to check username',
        })
        if (!decoded.ok) throw new Error('Failed to check username')
        return { status: decoded.data.found ? 'found' : 'not-found' }
    },

    /** `init` lets link previews read the public profile without the viewer's session, in a given language. */
    getByUsername: async (
        username: string,
        init: { includeAuth?: boolean; headers?: Record<string, string>; signal?: AbortSignal } = {}
    ): Promise<ApiUser> => {
        // a handle from a url must stay one path segment
        const response = await serverFetch(`/users/username/${encodeURIComponent(username)}`, {
            method: 'GET',
            ...init,
        })
        // An unknown or deactivated handle 404s. Resolving with that body let the
        // error pass as a profile, and the person cache kept it for minutes.
        if (!response.ok) throw await apiErrorFromResponse(response, 'Failed to fetch user')
        const decodedBody = await decodeApiResponse(response, rawUnknownBodyDecoder, {
            route: '/users/username/{username}',
            method: 'GET',
            fallbackMessage: 'The profile has the wrong shape.',
        })
        if (!decodedBody.ok) throw new Error('The profile has the wrong shape.')
        // a failed read: the send screen shows "user not found", and the URL parser resolves no wallet
        const profile = parsePublicProfile(decodedBody.data.body)
        if (!profile.ok) {
            reportApiContractError(
                '/users/username/{username}',
                'GET',
                pointerFragment(profile.pointer),
                response.status
            )
            throw new Error('The profile has the wrong shape.')
        }
        return profile.value
    },

    getInteractionStatus: async (userIds: string[]): Promise<Record<string, boolean>> => {
        // returns a map of userIds to booleans indicating if the current user has sent money to them
        const response = await serverFetch('/users/interaction-status', {
            method: 'POST',
            body: JSON.stringify({ userIds }),
        })
        const decoded = await decodeApiResponse(response, interactionStatusDecoder, {
            route: '/users/interaction-status',
            method: 'POST',
            fallbackMessage: 'Failed to fetch interaction status',
        })
        if (!decoded.ok) throw new Error(decoded.error)
        return decoded.data
    },

    requestByUsername: async ({
        username,
        amount,
        toAddress,
        attachment,
    }: {
        username: string
        /** blank leaves the amount to the requestee, who chooses it before paying */
        amount: string
        toAddress: string
        attachment?: IAttachmentOptions
    }): Promise<TCharge> => {
        const price: Pick<CreateChargeRequest, 'pricing_type' | 'local_price'> = amount
            ? { pricing_type: 'fixed_price', local_price: { amount, currency: 'USD' } }
            : { pricing_type: 'no_price' }
        return chargesApi.create({
            ...price,
            baseUrl: BASE_URL,
            requestId: undefined,
            requestProps: {
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                tokenAddress: PEANUT_WALLET_TOKEN,
                tokenType: peanutInterfaces.EPeanutLinkType.erc20,
                tokenSymbol: PEANUT_WALLET_TOKEN_SYMBOL,
                tokenDecimals: PEANUT_WALLET_TOKEN_DECIMALS,
                requesteeUsername: username,
                recipientAddress: toAddress,
            },
            attachment: attachment?.rawFile,
            reference: attachment?.message,
            mimeType: attachment?.rawFile?.type,
            filename: attachment?.rawFile?.name,
        })
    },

    // Self-service account deletion (V1). Disables the account server-side and
    // starts the 30-day data-deletion clock. The user is taken from the JWT, so
    // there is no body — a user can only delete their own account.
    //
    // Rejects with AccountHasBalanceError when the account still holds funds:
    // after the 30-day restore window the money is out of reach, so the server
    // refuses until it is moved out. The client gates on its own balance first;
    // this covers the cases where the local figure was stale or had not loaded.
    requestDeletion: async (): Promise<void> => {
        const response = await serverFetch('/users/me/delete', { method: 'POST' })
        if (response.ok) return
        const decoded = await decodeApiResponse(response, rawUnknownBodyDecoder, {
            route: '/users/me/delete',
            method: 'POST',
            fallbackMessage: 'Failed to request account deletion',
        })
        const body = !decoded.ok && decoded.kind === 'http' && isRecord(decoded.body) ? decoded.body : null
        if (body?.error === 'ACCOUNT_HAS_BALANCE') {
            throw new AccountHasBalanceError(typeof body.balanceUsd === 'string' ? body.balanceUsd : null)
        }
        throw new ApiError('Failed to request account deletion', {
            status: response.status,
            code:
                typeof body?.code === 'string'
                    ? body.code
                    : body?.error === 'DEPOSIT_ACCOUNTS_UNAVAILABLE'
                      ? body.error
                      : undefined,
        })
    },
}
