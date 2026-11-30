'use client'

/**
 * Provider-neutral Pix calls (peanut-api-ts /pix/*). The API sends each call to the provider the
 * user's route names (capabilities.routes), and its answers name no provider the app branches on.
 * Every failed call throws an ApiError, so screens branch on its wire `code`, never on the message.
 */

import {
    decodeApiResponseOrThrow,
    openApiDecoder,
    type OpenApiOperationResponse,
    type OpenApiValidatedOperation,
} from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { jsonStringify } from '@/utils/cookie-url.utils'
import type { paths } from '@/types/api.generated'

type ApiFetchInit = NonNullable<Parameters<typeof apiFetch>[1]>
type Json<T> = T extends { content: { 'application/json': infer Body } } ? Body : never
type QuoteOperation = paths['/pix/quote']['get']

export type PixQuoteRequest = QuoteOperation['parameters']['query']
export type PixQuote = Json<QuoteOperation['responses'][200]>
/** One deposit, as POST /pix/deposit opens it and GET /pix/deposit/:intentId reads it. */
export type PixDeposit = Json<paths['/pix/deposit/{intentId}']['get']['responses'][200]>
export type PixKeyInfo = Json<paths['/pix/key']['post']['responses'][200]>
export type PixWithdrawDisplay = Json<paths['/pix/withdraw/preview']['post']['responses'][200]>
export type PixWithdrawOpened = Json<paths['/pix/withdraw']['post']['responses'][200]>
/** How the wallet funds the withdrawal; `kind` says which calls it signs. */
export type PixWithdrawSign = PixWithdrawOpened['sign']
export type PixWithdrawSubmitRequest = Json<paths['/pix/withdraw/submit']['post']['requestBody']>
export type PixWithdrawSubmitted = Json<paths['/pix/withdraw/submit']['post']['responses'][200]>
/** One withdrawal or send to a Pix key: where it stands, whom it paid, and a send's QR reward. */
export type PixWithdrawal = Json<paths['/pix/withdraw/{intentId}']['get']['responses'][200]>

/** A merchant QR payment (a Pix BR Code) on the neutral pay routes: its review, the payment it opens, and its read. */
export type PixPayPreviewRequest = Json<paths['/pix/pay/preview']['post']['requestBody']>
export type PixPayDisplay = Json<paths['/pix/pay/preview']['post']['responses'][200]>
export type PixPayRequest = Json<paths['/pix/pay']['post']['requestBody']>
export type PixPayOpened = Json<paths['/pix/pay']['post']['responses'][200]>
export type PixPayment = Json<paths['/pix/pay/{intentId}']['get']['responses'][200]>
export type PixPayState = PixPayment['state']

/** One amount: reais to credit, USDC to convert, or USDC to leave the wallet with every fee (`spendUsd`, "Use balance"). */
export type PixWithdrawRequest = { pixKey: string } & (
    | { amountBrl: string }
    | { amountUsd: string }
    | { spendUsd: string }
)

async function call<Op extends OpenApiValidatedOperation>(
    operation: Op,
    path: string,
    init: ApiFetchInit,
    fallbackMessage: string
): Promise<OpenApiOperationResponse<Op>> {
    const response = await apiFetch(path, init)
    return decodeApiResponseOrThrow(response, openApiDecoder(operation), {
        route: operation,
        method: init.method ?? 'GET',
        fallbackMessage,
    })
}

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })
const GET: RequestInit = { method: 'GET' }

export const pixApi = {
    /** An indicative quote for amount entry: no ticket, no key lookup; the deposit and the review quote again. */
    quote: (request: PixQuoteRequest): Promise<PixQuote> => {
        const query = new URLSearchParams(
            Object.entries(request).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
        )
        return call('GET /pix/quote', `/pix/quote?${query.toString()}`, GET, 'Could not quote the amount')
    },

    createDeposit: (amountBrl: string): Promise<PixDeposit> =>
        call('POST /pix/deposit', '/pix/deposit', post({ amountBrl }), 'Could not create the Pix code'),

    readDeposit: (intentId: string): Promise<PixDeposit> =>
        call(
            'GET /pix/deposit/{intentId}',
            `/pix/deposit/${encodeURIComponent(intentId)}`,
            GET,
            'Could not read the deposit'
        ),

    lookupKey: (pixKey: string): Promise<PixKeyInfo> =>
        call('POST /pix/key', '/pix/key', post({ pixKey }), 'Could not look up the Pix key'),

    previewWithdrawal: (request: PixWithdrawRequest): Promise<PixWithdrawDisplay> =>
        call('POST /pix/withdraw/preview', '/pix/withdraw/preview', post(request), 'Could not quote the withdrawal'),

    openWithdrawal: (request: PixWithdrawRequest): Promise<PixWithdrawOpened> =>
        call('POST /pix/withdraw', '/pix/withdraw', post(request), 'Could not start the withdrawal'),

    /**
     * `transfer-then-submit`: the API opens the payout order for the locked price, then broadcasts the
     * signed transfer. The signed UserOp carries bigints, and the broadcast can take a while.
     */
    submitWithdrawal: (request: PixWithdrawSubmitRequest): Promise<PixWithdrawSubmitted> =>
        call(
            'POST /pix/withdraw/submit',
            '/pix/withdraw/submit',
            { method: 'POST', body: jsonStringify(request), timeoutMs: 120_000 },
            'Could not send the withdrawal'
        ),

    /** `deposit-with-id`: the mined transaction that funds the withdrawal. Optional for the money: the provider's events move it either way. */
    reportFunding: (intentId: string, txHash: string): Promise<{ status: string }> =>
        call(
            'POST /pix/withdraw/{intentId}/funded',
            `/pix/withdraw/${encodeURIComponent(intentId)}/funded`,
            post({ txHash }),
            'Could not report the withdrawal'
        ),

    /** The review of a merchant QR code: who is paid, the reais, the USDC that leaves and the fee. Opens nothing. */
    previewPayment: (request: PixPayPreviewRequest): Promise<PixPayDisplay> =>
        call('POST /pix/pay/preview', '/pix/pay/preview', post(request), 'Could not read the Pix code'),

    /** Opens the payment and says what the wallet signs. One `idempotencyKey` opens one payment. */
    openPayment: (request: PixPayRequest): Promise<PixPayOpened> =>
        call('POST /pix/pay', '/pix/pay', post(request), 'Could not start the payment'),

    /** The mined transaction that funds the payment. Optional for the money; the API's retry guard reads it. */
    reportPaymentFunding: (intentId: string, txHash: string): Promise<{ status: string }> =>
        call(
            'POST /pix/pay/{intentId}/funded',
            `/pix/pay/${encodeURIComponent(intentId)}/funded`,
            post({ txHash }),
            'Could not report the payment'
        ),

    /** Owner only. A paid send to another person's key carries its QR reward (`perk`, null until issued). */
    readWithdrawal: (intentId: string): Promise<PixWithdrawal> =>
        call(
            'GET /pix/withdraw/{intentId}',
            `/pix/withdraw/${encodeURIComponent(intentId)}`,
            GET,
            'Could not read the withdrawal'
        ),

    readPayment: (intentId: string): Promise<PixPayment> =>
        call('GET /pix/pay/{intentId}', `/pix/pay/${encodeURIComponent(intentId)}`, GET, 'Could not read the payment'),
}
