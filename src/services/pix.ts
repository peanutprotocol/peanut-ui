'use client'

/**
 * Provider-neutral Pix calls (peanut-api-ts /pix/*). The API sends each call to the provider the
 * user's route names (capabilities.routes), and its answers name no provider the app branches on.
 * Every failed call throws an ApiError, so screens branch on its wire `code`, never on the message.
 */

import { apiErrorFromResponse } from '@/services/api-error'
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
/** Reusable zero-amount Pix deposit code, or `{ available: false }` when the rollout gate is off. */
export type PixReusableDepositCode = Json<paths['/pix/deposit/reusable']['get']['responses'][200]>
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

/** Result of cancelling an unsigned deposit-with-id payout before signing (TASK-26007). */
export type PixCancelResult = Json<paths['/pix/withdraw/{intentId}/cancel']['post']['responses'][200]>

/** One amount: reais to credit, USDC to convert, or USDC to leave the wallet with every fee (`spendUsd`, "Use balance"). */
export type PixWithdrawRequest = { pixKey: string } & (
    | { amountBrl: string }
    | { amountUsd: string }
    | { spendUsd: string }
)
/** A review's preparation (TASK-25863): the signature's facts, and the token its open sends back once. */
export type PixPrepared = NonNullable<PixPayDisplay['prepared']>
type WithdrawPreviewOptions = Pick<Json<paths['/pix/withdraw/preview']['post']['requestBody']>, 'prepare'>
type WithdrawOpenOptions = Pick<Json<paths['/pix/withdraw']['post']['requestBody']>, 'prepared'>

async function call<T>(path: string, init: ApiFetchInit, fallbackMessage: string): Promise<T> {
    const response = await apiFetch(path, init)
    if (!response.ok) throw await apiErrorFromResponse(response, fallbackMessage)
    return (await response.json()) as T
}

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })
const GET: RequestInit = { method: 'GET' }

export const pixApi = {
    /** An indicative quote for amount entry: no ticket, no key lookup; the deposit and the review quote again. */
    quote: (request: PixQuoteRequest) => {
        const query = new URLSearchParams(
            Object.entries(request).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
        )
        return call<PixQuote>(`/pix/quote?${query.toString()}`, GET, 'Could not quote the amount')
    },

    createDeposit: (amountBrl: string) =>
        call<PixDeposit>('/pix/deposit', post({ amountBrl }), 'Could not create the Pix code'),

    readDeposit: (intentId: string) =>
        call<PixDeposit>(`/pix/deposit/${encodeURIComponent(intentId)}`, GET, 'Could not read the deposit'),

    /** Returns the user's reusable zero-amount Pix code (creates no pending deposit intent), or `{ available: false }`. */
    readReusableDepositCode: () =>
        call<PixReusableDepositCode>('/pix/deposit/reusable', GET, 'Could not load the reusable Pix code'),

    lookupKey: (pixKey: string) => call<PixKeyInfo>('/pix/key', post({ pixKey }), 'Could not look up the Pix key'),

    /** Asks the API to prepare the signature beside the review unless `prepare: false`; opens nothing. */
    previewWithdrawal: (request: PixWithdrawRequest & WithdrawPreviewOptions) =>
        call<PixWithdrawDisplay>(
            '/pix/withdraw/preview',
            post({ prepare: true, ...request }),
            'Could not quote the withdrawal'
        ),

    /** `prepared` is the review's token: the open uses that preparation or opens nothing. */
    openWithdrawal: (request: PixWithdrawRequest & WithdrawOpenOptions) =>
        call<PixWithdrawOpened>('/pix/withdraw', post(request), 'Could not start the withdrawal'),

    /**
     * `transfer-then-submit`: the API opens the payout order for the locked price, then broadcasts the
     * signed transfer. The signed UserOp carries bigints, and the broadcast can take a while.
     */
    submitWithdrawal: (request: PixWithdrawSubmitRequest) =>
        call<PixWithdrawSubmitted>(
            '/pix/withdraw/submit',
            { method: 'POST', body: jsonStringify(request), timeoutMs: 120_000 },
            'Could not send the withdrawal'
        ),

    /** `deposit-with-id`: the mined transaction that funds the withdrawal. Optional for the money: the provider's events move it either way. */
    reportFunding: (intentId: string, txHash: string) =>
        call<{ status: string }>(
            `/pix/withdraw/${encodeURIComponent(intentId)}/funded`,
            post({ txHash }),
            'Could not report the withdrawal'
        ),

    /**
     * `deposit-with-id`: cancels an unsigned withdrawal when the user leaves before signing so its
     * float advance returns at once. Idempotent; no-op when already signed, ended, or not on the float.
     */
    cancelWithdrawal: (intentId: string, init?: Pick<ApiFetchInit, 'keepalive'>) =>
        call<PixCancelResult>(
            `/pix/withdraw/${encodeURIComponent(intentId)}/cancel`,
            { method: 'POST', idempotent: true, callerReportsFailures: true, ...init },
            'Could not cancel the withdrawal'
        ),

    /**
     * The review of a merchant QR code: who is paid, the reais, the USDC that leaves and the fee. Opens
     * nothing. Asks the API to prepare the signature beside it unless `prepare: false`.
     */
    previewPayment: (request: PixPayPreviewRequest) =>
        call<PixPayDisplay>('/pix/pay/preview', post({ prepare: true, ...request }), 'Could not read the Pix code'),

    /**
     * Opens the payment and says what the wallet signs. One `idempotencyKey` opens one payment. `prepared`
     * is the review's token: the open uses that preparation or opens nothing.
     */
    openPayment: (request: PixPayRequest) =>
        call<PixPayOpened>('/pix/pay', post(request), 'Could not start the payment'),

    /** The mined transaction that funds the payment. Optional for the money; the API's retry guard reads it. */
    reportPaymentFunding: (intentId: string, txHash: string) =>
        call<{ status: string }>(
            `/pix/pay/${encodeURIComponent(intentId)}/funded`,
            post({ txHash }),
            'Could not report the payment'
        ),

    /**
     * Cancels an unsigned QR payment when the user leaves or changes the amount before signing so
     * its float advance returns at once. Idempotent; no-op when already signed, ended, or not on the float.
     */
    cancelPayment: (intentId: string, init?: Pick<ApiFetchInit, 'keepalive'>) =>
        call<PixCancelResult>(
            `/pix/pay/${encodeURIComponent(intentId)}/cancel`,
            { method: 'POST', idempotent: true, callerReportsFailures: true, ...init },
            'Could not cancel the payment'
        ),

    /** Owner only. A paid send to another person's key carries its QR reward (`perk`, null until issued). */
    readWithdrawal: (intentId: string) =>
        call<PixWithdrawal>(`/pix/withdraw/${encodeURIComponent(intentId)}`, GET, 'Could not read the withdrawal'),

    readPayment: (intentId: string) =>
        call<PixPayment>(`/pix/pay/${encodeURIComponent(intentId)}`, GET, 'Could not read the payment'),
}
