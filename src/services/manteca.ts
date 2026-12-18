import type { PixQrHost } from '@/utils/pix-qr-host'
import { validateNumericResponse } from '@/lib/numeric-response'
import {
    type MantecaDepositResponseData,
    type MantecaWithdrawResponse,
    type CreateMantecaOnrampParams,
} from '@/types/manteca.types'
import { serverFetch } from '@/utils/api-fetch'
import { ApiError, apiErrorFromResponse } from '@/services/api-error'
import { isNetworkLayerFailure } from '@/utils/network-triage'
import { jsonStringify } from '@/utils/general.utils'
import { reportApiContractError } from '@/utils/api-contracts'
import { pointerFragment } from '@/utils/json-shape'
import { MantecaDepositOutcomeUnknownError, parseMantecaDeposit } from './manteca-deposit'
import type { Address } from 'viem'
import type { SignUserOperationReturnType } from '@zerodev/sdk/actions'
import type { paths } from '@/types/api.generated'

export interface QrPaymentRequest {
    qrCode: string
    amount?: string
    qrType?: string
    /**
     * Stable per-scan key. The backend replays the price lock it already
     * created for this key instead of minting a second one at Manteca, which is
     * what makes retrying this POST after a timeout safe. Optional so an API
     * build without the guard still accepts the request.
     */
    idempotencyKey?: string
}

export type QrPayment = {
    id: string
    externalId: string
    sessionId: string
    status: string
    currentStage: string
    stages: unknown[]
    type: 'QR3_PAYMENT' | 'PIX'
    details: {
        depositAddress: Address
        paymentAsset: string
        paymentAgainst: string
        paymentAgainstAmount: string
        paymentAssetAmount: string
        paymentPrice: string
        priceExpireAt: string
        merchant: {
            name: string
        }
    }
    perk?: {
        eligible: boolean
        discountPercentage: number
        /** Local reveal flag (hold-to-claim done). NOT payout settlement —
         *  see `payoutStatus` for that. */
        claimed?: boolean
        amountSponsored?: number
        txHash?: string
        /** perk_usage row the reward was issued under. Present once the API
         *  returns after durable issuance (TASK-22692); absent from older APIs. */
        usageId?: string
        /** Settlement of the reward transfer itself, which now completes after
         *  the response. `pending` is still an earned reward. */
        payoutStatus?: 'pending' | 'completed' | 'failed'
    }
}

/** Client-minted UUID naming one signed payment attempt in `qr_payment_stage`
 *  telemetry. Telemetry only — never an idempotency, auth or funding key. */
export type ClientPaymentAttemptBody = { clientPaymentAttemptId?: string; pixQrHost?: PixQrHost }

export type QrPaymentCharge = {
    uuid: string
    createdAt: string
    link: string
    chainId: string
    tokenAmount: string
    tokenAddress: string
    tokenDecimals: number
    tokenType: string
    tokenSymbol: string
}

export type QrPaymentLock = {
    code: string
    type: string
    companyId: string
    userId: string
    userNumberId: string
    userExternalId: string
    paymentRecipientName: string
    paymentRecipientLegalId: string
    /** The bank that receives the payment, as the PIX directory names it. Only on a lock the
     *  API made from a bare PIX key, and only when the directory answered (TASK-23738). */
    paymentRecipientBankName?: string
    paymentAssetAmount: string
    paymentAsset: string
    paymentPrice: string
    paymentAgainstAmount: string
    paymentAgainst: string
    expireAt: string
    /** Milliseconds the lock had left when the API answered. Read this, not
     *  `expireAt`, against the device clock (see receiveLock). */
    expiresInMs?: number
    creationTime: string
    /** Entity-aware Manteca deposit address served by the API (per-entity
     *  balances from 2026-09-14). Optional only while an older API without
     *  the field may still be deployed — prefer it over local constants. */
    depositAddress?: Address
    legalEntity?: string
    /** The payer's payment to this payee that the provider is still confirming, if any: a second
     *  payment asks first, since both may go through. Absent from an older API. */
    unsettledPayeePayment?: UnsettledPayeePayment
}

export type UnsettledPayeePayment = {
    intentId: string
    /** In the merchant's currency, as Activity shows it. */
    amount: string
    currency: string
    createdAt: string
}

export type QrPaymentResponse =
    | {
          qrPayment: QrPayment
          charge: QrPaymentCharge
      }
    | { paymentLock: QrPaymentLock }

export type MantecaPrice = {
    ticker: string
    buy: string
    sell: string
    timestamp: string
    variation: {
        buy: {
            realtime: string
            daily: string
        }
        sell: {
            realtime: string
            daily: string
        }
    }
    // Manteca nests the effective (company) rate here as of 2026-07-01.
    effectivePrice?: { buy: string; sell: string }
    // Legacy top-level effective rate (pre-2026-07-01). Optional — kept only so a
    // provider rollback stays parseable; new reads should prefer `effectivePrice`.
    effectiveBuy?: string
    effectiveSell?: string
}

/** Owner of a PIX key. `legalIdMasked` keeps the first 2 and last 2 digits. Read from the API schema, so a contract change fails typecheck. */
export type PixKeyOwner = paths['/manteca/pix-key/owner']['post']['responses'][200]['content']['application/json']

/** Body of /manteca/withdraw/init. */
export type WithdrawInitRequest = {
    /** USD (USDC) amount. With `fiatAmount` it is only the fallback for an API
     *  that predates `fiatAmount` and ignores it. */
    amount: string
    /** The local amount the user typed, at most 2 decimals. The API ignores
     *  `amount` and prices the exact USDC for this amount (TASK-23997). */
    fiatAmount?: string
    currency: string
}

// withdraw init response - contains locked price for withdraw flow
export type WithdrawPriceLock = {
    priceLockCode: string
    price: string
    expiresAt: string
    /** Milliseconds the lock had left when the API answered. Read this, not
     *  `expiresAt`, against the device clock (see receiveLock). */
    expiresInMs?: number
    /** The exact USDC to sign and order, up to 6 decimals. For a `fiatAmount`
     *  request the API prices it so the bank receives that amount (TASK-23997). */
    usdAmount: string
    fiatAmount: string
    currency: string
    /** Entity-aware Manteca deposit address served by the API (per-entity
     *  balances from 2026-09-14). Optional only while an older API without
     *  the field may still be deployed — prefer it over local constants. */
    depositAddress?: Address
    legalEntity?: string
}

/**
 * A transport, timeout, abort, or non-JSON gateway failure: the caller's catch
 * triages it (TASK-21956) or recovers it, so it is rethrown, never flattened
 * into `{ error }` with its raw text.
 */
const isTransportOrGatewayFailure = (error: unknown) =>
    isNetworkLayerFailure(error) ||
    (error instanceof Error &&
        (error.name === 'MutationResponseTimeoutError' || error.name === 'AbortError' || error instanceof SyntaxError))

export const mantecaApi = {
    initiateQrPayment: async (data: QrPaymentRequest, options?: { timeoutMs?: number }): Promise<QrPaymentLock> => {
        const response = await serverFetch('/manteca/qr-payment/init', {
            method: 'POST',
            body: jsonStringify(data),
            ...(options?.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
        })

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}))
            /*
             * ApiError, not Error: the KYC rejection's discriminant is its
             * `code` (MANTECA_KYC_REQUIRED) while its `error` is a plain English
             * sentence, so a caller matching the prose breaks the moment the
             * backend rewords it. Message order is unchanged, so every existing
             * `error.message.includes(...)` matcher still sees what it did.
             */
            const fundOrigin =
                typeof errorData.allOperationsBlocked === 'boolean' ||
                typeof errorData.canRequestLimitIncrease === 'boolean'
                    ? {
                          allOperationsBlocked: errorData.allOperationsBlocked === true,
                          canRequestLimitIncrease: errorData.canRequestLimitIncrease === true,
                          ...(errorData.geo === 'AR' || errorData.geo === 'BR' ? { geo: errorData.geo } : {}),
                      }
                    : undefined
            throw new ApiError(errorData.error || errorData.message || `QR payment failed: ${response.statusText}`, {
                status: response.status,
                code: errorData.code,
                ...(fundOrigin ? { fundOrigin } : {}),
            })
        }

        return validateNumericResponse(await response.json())
    },
    /**
     * Complete QR payment with a pre-signed transaction.
     *
     * Two shapes by `kind`:
     * - 'userOp' (smart-only / mixed): backend broadcasts the signed kernel
     *   UserOp via the bundler. For mixed, the UserOp's batched callData
     *   embeds a Rain `withdrawAsset` call so collateral materializes into
     *   the smart account atomically with the transfer to MANTECA.
     * - 'rainWithdrawal' (collateral-only): backend submits the signed Rain
     *   withdrawal via the user's session-key UserOp with `directTransfer=true`
     *   straight to MANTECA's deposit address. One passkey tap (admin EIP-712).
     *
     * funding is reserved and claimed before the provider order is created;
     * a pending or failed claim is held, so the client never re-signs an
     * uncertain direct submission.
     */
    completeQrPaymentWithSignedTx: async (
        body: ClientPaymentAttemptBody &
            (
                | {
                      kind: 'userOp'
                      paymentLockCode: string
                      qrType?: string
                      signedUserOp: Pick<
                          SignUserOperationReturnType,
                          | 'sender'
                          | 'nonce'
                          | 'callData'
                          | 'signature'
                          | 'callGasLimit'
                          | 'verificationGasLimit'
                          | 'preVerificationGas'
                          | 'maxFeePerGas'
                          | 'maxPriorityFeePerGas'
                          | 'paymaster'
                          | 'paymasterData'
                          | 'paymasterVerificationGasLimit'
                          | 'paymasterPostOpGasLimit'
                          | 'factory'
                          | 'factoryData'
                      >
                      chainId: string
                      entryPointAddress: Address
                      /** Set when the UserOp embeds a Rain `withdrawAsset` call (mixed
                       *  strategy). Lets backend stamp the prepared intent with the
                       *  on-chain tx hash so the collateral webhook reconciles to the
                       *  right kind in history (vs. an unmatched generic charge). */
                      rainPreparationId?: string
                  }
                | {
                      kind: 'rainWithdrawal'
                      paymentLockCode: string
                      qrType?: string
                      signedRainWithdrawal: {
                          /** Classification hint only — never a target address. */
                          preparedCoordinatorAddress?: string
                          preparationId: string
                          amount: string
                          recipientAddress: Address
                          directTransfer: boolean
                          adminSalt: string
                          adminNonce: string
                          adminSignature: string
                          executorSignature: string
                          executorSalt: string
                          expiresAt: number
                      }
                      chainId: string
                  }
            )
    ): Promise<QrPayment> => {
        const response = await serverFetch('/manteca/qr-payment/complete-with-signed-tx', {
            method: 'POST',
            body: jsonStringify(body),
            timeoutMs: 120_000, // long-running signed-tx submission
        })

        if (!response.ok) {
            throw await apiErrorFromResponse(response, `QR payment failed: ${response.statusText}`)
        }

        return validateNumericResponse(await response.json())
    },
    getPrices: async (
        { asset, against }: { asset: string; against: string },
        options: { callerReportsFailures?: boolean } = {}
    ): Promise<MantecaPrice> => {
        const response = await serverFetch(`/manteca/prices?asset=${asset}&against=${against}`, {
            method: 'GET',
            ...options,
        })

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}))
            throw Object.assign(new Error(errorData.message || `Get prices failed: ${response.statusText}`), {
                status: response.status,
            })
        }

        return validateNumericResponse(await response.json())
    },
    deposit: async (params: CreateMantecaOnrampParams): Promise<MantecaDepositResponseData> => {
        const response = await serverFetch('/manteca/deposit', {
            method: 'POST',
            body: jsonStringify({
                amount: params.amount,
                isUsdDenominated: params.isUsdDenominated,
                currency: params.currency,
                chargeId: params.chargeId,
            }),
        })
        // A refusal's text is the generic "Unexpected error"; what it means is in `code`
        // (PROVIDER_REJECTED, MANTECA_ACCOUNT_REJECTED). The status tells a server error from a refusal.
        if (!response.ok) throw await apiErrorFromResponse(response, 'Failed to create the Manteca deposit order.')
        // A 200 the app cannot read is not a failed create: the API may have opened the order.
        const order = parseMantecaDeposit(await response.json())
        if (!order.ok) {
            reportApiContractError('/manteca/deposit', 'POST', pointerFragment(order.pointer), response.status)
            throw new MantecaDepositOutcomeUnknownError()
        }
        return order.value
    },

    // the user's newest unpaid deposit order in this currency, so the app shows it
    // again instead of creating a new one (Manteca cancels the older order)
    getOpenDeposit: async (currency: string): Promise<{ data?: MantecaDepositResponseData | null; error?: string }> => {
        try {
            const response = await serverFetch(`/manteca/deposit/open?currency=${encodeURIComponent(currency)}`)
            const data = await response.json()
            if (!response.ok) {
                return { error: data.error || 'Failed to fetch the open deposit order.' }
            }
            // only an explicit null means no open order; a body without `data` is no answer
            if (data.data === null) return { data: null }
            // a failed read: the amount step offers no open order and asks again before it creates one
            const order = parseMantecaDeposit(data.data)
            if (!order.ok) {
                reportApiContractError(
                    '/manteca/deposit/open',
                    'GET',
                    pointerFragment(`/data${order.pointer}`),
                    response.status
                )
                return { error: 'The open deposit order has the wrong shape.' }
            }
            return { data: order.value }
        } catch (error) {
            return { error: error instanceof Error ? error.message : 'An unexpected error occurred.' }
        }
    },

    getDepositStatus: async (
        depositId: string
        // stage: 1 = QR live awaiting fiat, >= 2 = fiat received (settling), null = no snapshot
    ): Promise<{ data?: { id: string; status: string; stage?: number | null; expired?: boolean }; error?: string }> => {
        try {
            const response = await serverFetch(`/manteca/deposit/${depositId}/status`)
            const data = await response.json()
            if (!response.ok) {
                return { error: data.error || 'Failed to fetch deposit status.' }
            }
            return { data }
        } catch (error) {
            return { error: error instanceof Error ? error.message : 'An unexpected error occurred.' }
        }
    },

    cancelDeposit: async (depositId: string): Promise<{ data?: MantecaDepositResponseData; error?: string }> => {
        try {
            const response = await serverFetch(`/manteca/deposit/${depositId}/cancel`, {
                method: 'PATCH',
            })

            const data = await response.json()

            if (!response.ok) {
                console.log('error', response)
                return { error: data.error || 'Failed to cancel manteca deposit.' }
            }

            return { data }
        } catch (error) {
            console.log('error', error)
            console.error('Error calling cancel manteca deposit API:', error)
            if (error instanceof Error) {
                return { error: error.message }
            }
            return { error: 'An unexpected error occurred.' }
        }
    },

    /**
     * Initialize withdraw with a locked price.
     * This locks the exchange rate for ~120 seconds so user sees the exact amount they'll receive.
     */
    initiateWithdraw: async (
        params: WithdrawInitRequest
    ): Promise<{
        data?: WithdrawPriceLock
        error?: string
        code?: string
        allOperationsBlocked?: boolean
        canRequestLimitIncrease?: boolean
        geo?: 'AR' | 'BR'
    }> => {
        try {
            const response = await serverFetch('/manteca/withdraw/init', {
                method: 'POST',
                body: jsonStringify(params),
            })

            const result = await response.json()
            if (!response.ok) {
                return {
                    error: result.error || result.message || 'Failed to lock withdraw price.',
                    ...(typeof result.code === 'string' ? { code: result.code } : {}),
                    ...(typeof result.allOperationsBlocked === 'boolean'
                        ? { allOperationsBlocked: result.allOperationsBlocked }
                        : {}),
                    ...(typeof result.canRequestLimitIncrease === 'boolean'
                        ? { canRequestLimitIncrease: result.canRequestLimitIncrease }
                        : {}),
                    ...(result.geo === 'AR' || result.geo === 'BR' ? { geo: result.geo } : {}),
                }
            }

            return { data: result }
        } catch (error) {
            console.error('Error calling manteca withdraw init API:', error)
            // See withdrawWithSignedTx: a flattened transport error skips the
            // page's withdraw_step:lock-rate triage capture entirely.
            if (isTransportOrGatewayFailure(error)) throw error
            if (error instanceof Error) {
                return { error: error.message }
            }
            return { error: 'An unexpected error occurred.' }
        }
    },

    /**
     * Complete withdraw with a pre-signed transaction.
     *
     * Two shapes by `kind` — same discriminated-union shape as the QR-pay
     * counterpart so a smart-wallet-empty card user can still offramp:
     *  - 'userOp' (smart-only / mixed): backend broadcasts the signed
     *    kernel UserOp via the bundler. For mixed, the UserOp's batched
     *    callData embeds a Rain `withdrawAsset` call so collateral
     *    materializes into the smart account atomically with the transfer
     *    to MANTECA. `rainPreparationId` lets backend stamp the prepared
     *    Rain intent with the on-chain hash so the collateral webhook
     *    reconciles to OFFRAMP in history.
     *  - 'rainWithdrawal' (collateral-only): backend submits the signed
     *    Rain withdrawal via the user's session-key UserOp with
     *    `directTransfer=true` straight to MANTECA's deposit address.
     *    One passkey tap (admin EIP-712) for an approved account when
     *    routing selects collateral-only.
     *
     * either branch reserves and claims the funding before the provider order
     * is created. the client never re-signs an uncertain direct submission.
     */
    withdrawWithSignedTx: async (
        body:
            | {
                  kind: 'userOp'
                  priceLockCode: string
                  amount: string
                  destinationAddress: string
                  currency: string
                  bankCode?: string
                  accountType?: string
                  signedUserOp: Pick<
                      SignUserOperationReturnType,
                      | 'sender'
                      | 'nonce'
                      | 'callData'
                      | 'signature'
                      | 'callGasLimit'
                      | 'verificationGasLimit'
                      | 'preVerificationGas'
                      | 'maxFeePerGas'
                      | 'maxPriorityFeePerGas'
                      | 'paymaster'
                      | 'paymasterData'
                      | 'paymasterVerificationGasLimit'
                      | 'paymasterPostOpGasLimit'
                      | 'factory'
                      | 'factoryData'
                  >
                  chainId: string
                  entryPointAddress: Address
                  rainPreparationId?: string
              }
            | {
                  kind: 'rainWithdrawal'
                  priceLockCode: string
                  amount: string
                  destinationAddress: string
                  currency: string
                  bankCode?: string
                  accountType?: string
                  signedRainWithdrawal: {
                      /** Classification hint only — never a target address. */
                      preparedCoordinatorAddress?: string
                      preparationId: string
                      amount: string
                      recipientAddress: Address
                      directTransfer: boolean
                      adminSalt: string
                      adminNonce: string
                      adminSignature: string
                      executorSignature: string
                      executorSalt: string
                      expiresAt: number
                  }
                  chainId: string
              }
    ): Promise<MantecaWithdrawResponse> => {
        try {
            const response = await serverFetch('/manteca/withdraw/complete-with-signed-tx', {
                method: 'POST',
                body: jsonStringify(body),
                timeoutMs: 120_000, // long-running signed-tx submission, mirrors completeQrPaymentWithSignedTx
            })

            const result: unknown = await response.json()
            const payload =
                result !== null && typeof result === 'object' && !Array.isArray(result)
                    ? (result as Record<string, unknown>)
                    : null
            if (!response.ok) {
                const errorText =
                    typeof payload?.error === 'string' && payload.error.length > 0 ? payload.error : undefined
                const errorCode =
                    typeof payload?.code === 'string' && payload.code.length > 0 ? payload.code : undefined
                if (response.status >= 500 && !errorText && !errorCode) {
                    reportApiContractError(
                        '/manteca/withdraw/complete-with-signed-tx',
                        'POST',
                        !payload ? 'invalid_shape:/' : 'invalid_shape:/error',
                        response.status
                    )
                    // An unreadable or unstructured 5xx (e.g. proxy JSON null or {})
                    // after broadcast is an unknown outcome: throw SyntaxError so
                    // recovery runs instead of returning a generic error that clears
                    // the pending-send guard.
                    throw new SyntaxError('Malformed Manteca withdraw error response')
                }
                return {
                    error: errorText ?? 'Failed to complete withdraw.',
                    message: typeof payload?.message === 'string' ? payload.message : undefined,
                    status: response.status,
                    ...(errorCode ? { code: errorCode } : {}),
                }
            }

            if (!payload || typeof payload.id !== 'string' || typeof payload.status !== 'string') {
                reportApiContractError(
                    '/manteca/withdraw/complete-with-signed-tx',
                    'POST',
                    !payload
                        ? 'invalid_shape:/'
                        : typeof payload.id !== 'string'
                          ? 'invalid_shape:/id'
                          : 'invalid_shape:/status',
                    response.status
                )
                // Signed funds may already have moved; throw SyntaxError so
                // isTransportOrGatewayFailure rethrows and triggers recovery
                // instead of claiming false success or clearing the pay guard.
                throw new SyntaxError('Malformed Manteca withdraw response')
            }

            return { data: payload as MantecaWithdrawResponse['data'] }
        } catch (error) {
            console.error('Error calling manteca withdraw complete-with-signed-tx API:', error)
            // Transport, timeout, abort, and non-JSON gateway error pages must
            // reach the caller's catch: flattening them into { error } sends
            // the page down its result.error branch, skipping both network
            // triage (TASK-21956) and double-send recovery.
            if (isTransportOrGatewayFailure(error)) throw error
            if (error instanceof Error) {
                return { error: error.message }
            }
            return { error: 'An unexpected error occurred.' }
        }
    },
    /**
     * Resolves a PIX key to its owner. A 404 ApiError with
     * PAYMENT_DESTINATION_NOT_FOUND means the key does not exist; any other
     * failure only means no name is available.
     */
    getPixKeyOwner: async (pixKey: string): Promise<PixKeyOwner> => {
        const response = await serverFetch('/manteca/pix-key/owner', {
            method: 'POST',
            body: jsonStringify({ pixKey }),
            // The API gives Manteca 5s; past this the user continues without a name.
            timeoutMs: 8_000,
        })
        if (!response.ok) {
            throw await apiErrorFromResponse(response, `PIX key lookup failed: ${response.statusText}`)
        }
        return validateNumericResponse(await response.json())
    },
    /** Saves a PIX key to the user's address book under `label`; saving a saved key renames it. */
    savePixKey: async (pixKey: string, label: string): Promise<void> => {
        const response = await serverFetch('/manteca/pix-key/saved', {
            method: 'POST',
            body: jsonStringify({ pixKey, label }),
        })
        if (!response.ok) {
            throw await apiErrorFromResponse(response, `Saving the PIX key failed: ${response.statusText}`)
        }
    },
}
