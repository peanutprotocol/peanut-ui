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
import { reportApiContractError } from '@/utils/api-contracts'
import { pointerFragment } from '@/utils/json-shape'
import { parsePublicProfile } from './public-profile'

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
    badges?: Array<{
        code: string
        name: string
        description: string | null
        publicDescription?: string | null
        shareLine?: string
        iconUrl: string | null
        color?: string | null
        earnedAt?: string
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
            const body = await response.json().catch(() => null)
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

        const body = (await response.json()) as { found: boolean }
        return { status: body.found ? 'found' : 'not-found' }
    },

    getByUsername: async (username: string): Promise<ApiUser> => {
        const response = await serverFetch(`/users/username/${username}`, {
            method: 'GET',
        })
        // An unknown or deactivated handle 404s. Resolving with that body let the
        // error pass as a profile, and the person cache kept it for minutes.
        if (!response.ok) throw await apiErrorFromResponse(response, 'Failed to fetch user')
        // a failed read: the send screen shows "user not found", and the URL parser resolves no wallet
        const profile = parsePublicProfile(await response.json())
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
        return await response.json()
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
    // deletion is irreversible, so the server refuses until the money is moved
    // out. The client gates on its own balance first; this covers the cases
    // where the local figure was stale or had not loaded.
    requestDeletion: async (): Promise<void> => {
        const response = await serverFetch('/users/me/delete', { method: 'POST' })
        if (response.ok) return
        const body = await response.json().catch(() => null)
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
