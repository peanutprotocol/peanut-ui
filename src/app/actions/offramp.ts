import {
    type OfframpQuote,
    type UsdPayoutRailFees,
    type TCreateGuestOfframpRequest,
    type TCreateOfframpRequest,
} from '../../services/services.types'
import { parseStaleFeeQuote, parseUsdPayoutRailFees, type UsdPayoutFeeQuote } from '../../services/usd-payout-rail-fees'
import { serverFetch } from '@/utils/api-fetch'
import * as Sentry from '@/utils/sentry-lazy'

interface CreateOfframpResult {
    data?: CreateOfframpSuccessResponse
    error?: string
    code?: string
    status?: number
    /** Set when the payout fee changed since the review: nothing was created. */
    staleFee?: UsdPayoutFeeQuote
}

export type CreateOfframpSuccessResponse = {
    transferId: string
    depositInstructions: {
        toAddress: string
        blockchainMemo?: string
    }
    /** The OFFRAMP intent. Absent on the guest route. */
    intentId?: string
}

/** The body of a refused create. A gateway answers a 502 with plain text, which says nothing to a user. */
const readErrorBody = (response: Response): Promise<{ userMessage?: string; error?: string; code?: string }> =>
    response.json().catch(() => ({}))

/**
 * Initiate an off-ramp transfer.
 *
 * calls the `/bridge/offramp/create` API endpoint to create the transfer
 * and returns the provider's instructions for the user to deposit funds
 *
 * @param params - The data needed to create the off-ramp transfer.
 * @returns An object containing either the successful response data or an error.
 */
export async function createOfframp(params: TCreateOfframpRequest): Promise<CreateOfframpResult> {
    try {
        const response = await serverFetch('/bridge/offramp/create', {
            method: 'POST',
            body: JSON.stringify({
                ...params,
                provider: 'bridge', // note: bridge is currently the only provider
            }),
            // The first withdraw on a rail grants the endorsement inside this
            // request, and that grant polls the provider before the transfer
            // is even created. The default client budget is 20s, so the
            // browser could abort mid-grant, after the transfer exists. A retry
            // with the same `idempotencyKey` gets that transfer back. Same
            // budget confirm already takes, for the same reason.
            timeoutMs: 60_000,
        })

        if (!response.ok) {
            const data = await readErrorBody(response)
            return {
                error: data.userMessage || data.error || 'Failed to create off-ramp transfer.',
                code: data.code,
                status: response.status,
                staleFee: parseStaleFeeQuote(data),
            }
        }

        return { data: await response.json() }
    } catch (error) {
        console.error('Error calling create off-ramp API:', error)
        if (error instanceof Error) {
            return { error: error.message }
        }
        return { error: 'An unexpected error occurred.' }
    }
}

/**
 * Quote a withdrawal at the current rate, Peanut's FX margin included: for a
 * typed bank amount (`destinationAmount`) the USDC that pays it, for typed USDC
 * (`sourceAmount`) the bank payout. Without an amount, only the rate.
 */
export async function getOfframpQuote(
    destinationCurrency: string,
    { destinationAmount, sourceAmount }: { destinationAmount?: string; sourceAmount?: string } = {}
): Promise<{ data?: OfframpQuote; error?: string }> {
    try {
        const query = new URLSearchParams({ destinationCurrency })
        if (destinationAmount) query.set('destinationAmount', destinationAmount)
        if (sourceAmount) query.set('sourceAmount', sourceAmount)
        const response = await serverFetch(`/bridge/offramp/quote?${query.toString()}`, { method: 'GET' })
        const data = await response.json()
        if (!response.ok) {
            return { error: data.error || 'Failed to get the offramp quote.' }
        }
        return { data }
    } catch (error) {
        console.error('Error calling offramp quote API:', error)
        return { error: error instanceof Error ? error.message : 'An unexpected error occurred.' }
    }
}

const RAIL_FEES_ROUTE = '/bridge/offramp/rail-fees'

/** The sum a USD payout is priced for: what the bank must get, or the total that leaves the balance. */
export type UsdPayoutSum = { bankReceives: string } | { amountUsd: string }

/**
 * The rails a USD withdrawal may use and the fee for each, from the backend's
 * one fee table. The app shows these and never a fee of its own. With a sum,
 * the answer says for each rail the fee, what the bank gets and the total.
 */
export async function getUsdPayoutRailFees(sum?: UsdPayoutSum): Promise<{ data?: UsdPayoutRailFees; error?: string }> {
    try {
        const query = sum ? `?${new URLSearchParams({ ...sum })}` : ''
        const response = await serverFetch(`${RAIL_FEES_ROUTE}${query}`, { method: 'GET' })
        const body = await response.json()
        if (!response.ok) return { error: body.error || 'Failed to get the payout fees.' }
        const data = parseUsdPayoutRailFees(body)
        if (!data) {
            Sentry.captureMessage('USD payout fee table has the wrong shape', {
                level: 'warning',
                extra: { route: RAIL_FEES_ROUTE, method: 'GET' },
            })
            return { error: 'The payout fees have the wrong shape.' }
        }
        return { data }
    } catch (error) {
        console.error('Error calling offramp rail fees API:', error)
        return { error: error instanceof Error ? error.message : 'An unexpected error occurred.' }
    }
}

/**
 * The rails the provider says this US account can take (`payment_rails`),
 * or null when it does not say. A wire needs an address the bank accepts.
 */
export async function getExternalAccountPaymentRails(
    customerId: string,
    externalAccountId: string
): Promise<{ data?: { supported: string[] } | null; error?: string }> {
    try {
        const response = await serverFetch(
            `/bridge/customers/${encodeURIComponent(customerId)}/external-accounts/${encodeURIComponent(externalAccountId)}`,
            { method: 'GET' }
        )
        const data = await response.json()
        if (!response.ok) return { error: data.error || 'Failed to read the bank account.' }
        const supported = data?.payment_rails?.supported
        return { data: Array.isArray(supported) ? { supported: supported.map(String) } : null }
    } catch (error) {
        console.error('Error calling external account API:', error)
        return { error: error instanceof Error ? error.message : 'An unexpected error occurred.' }
    }
}

/**
 * Claim a send link to a bank account as a guest. The API resolves the sender
 * from the link and checks `signature` — the link key's signature over
 * guestBankClaimMessage(sendLinkPubKey, destination.externalAccountId).
 * A repeat to the same account returns the same transfer.
 */
export async function createOfframpForGuest(params: TCreateGuestOfframpRequest): Promise<CreateOfframpResult> {
    try {
        const response = await serverFetch('/bridge/offramp/create-for-guest', {
            method: 'POST',
            body: JSON.stringify(params),
            // the guest's name, address and link signature must not reach telemetry
            redactTelemetry: true,
            // same budget as createOfframp: the endorsement grant can run inside this request
            timeoutMs: 60_000,
        })

        if (!response.ok) {
            const data = await readErrorBody(response)
            return {
                error: data.userMessage || data.error || 'Failed to create off-ramp transfer for guest.',
                code: data.code,
                status: response.status,
                staleFee: parseStaleFeeQuote(data),
            }
        }

        return { data: await response.json() }
    } catch (error) {
        console.error('Error calling create off-ramp for guest API:', error)
        if (error instanceof Error) {
            return { error: error.message }
        }
        return { error: 'An unexpected error occurred.' }
    }
}

/**
 * Confirm an off-ramp transfer after the user has sent funds.
 *
 * this calls the `/bridge/transfers/:transferId/confirm` API endpoint, providing
 * the on-chain transaction hash. This makes the transfer visible in the user's history.
 *
 * NOTE: this is called AFTER the on-chain deposit has already succeeded — the
 * user's money is already at the Bridge deposit address. A timeout here is
 * NOT safe to blindly retry from the wallet side (that would re-send funds).
 * We bump the timeout well above the 10s default so the BE has time to write
 * the transfer row + send confirmation, matching the long-running confirm
 * pattern used by manteca.ts / rain.ts. Callers must additionally distinguish
 * "on-chain succeeded, confirm failed" from "on-chain never happened" before
 * surfacing a Retry action.
 *
 * @param transferId - The ID of the transfer to confirm.
 * @param txHash - The on-chain transaction hash from the user's deposit.
 * @returns An object containing either the successful response data or an error.
 */
export async function confirmOfframp(
    transferId: string,
    txHash: string
): Promise<{ data?: { success: boolean }; error?: string; code?: string }> {
    try {
        const response = await serverFetch(`/bridge/transfers/${transferId}/confirm`, {
            method: 'POST',
            body: JSON.stringify({ txHash }),
            timeoutMs: 60_000,
        })

        if (!response.ok) {
            const data = await response.json()
            return {
                error: data.userMessage || data.error || 'Failed to confirm off-ramp transfer.',
                // TRANSFER_ALREADY_CONFIRMED: a recovery's second confirm of the same deposit
                ...(typeof data.code === 'string' ? { code: data.code } : {}),
            }
        }

        return { data: { success: true } }
    } catch (error) {
        console.error('Error calling confirm off-ramp API:', error)
        if (error instanceof Error) {
            return { error: error.message }
        }
        return { error: 'An unexpected error occurred.' }
    }
}
