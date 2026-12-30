import { requirePaymentMoney } from '@/lib/money'
import { validateNumericResponse } from '@/lib/numeric-response'
import { isStableCoin, jsonParse } from '@/utils/general.utils'
import {
    type TRequestChargeResponse,
    type PaymentCreationResponse,
    type TCharge,
    type CreateChargeRequest,
} from './services.types'
import { apiFetch, serverFetch } from '@/utils/api-fetch'
import { apiErrorFromResponse } from './api-error'
import { isDemoMode } from '@/utils/demo'

export const chargesApi = {
    create: async (data: CreateChargeRequest): Promise<TCharge> => {
        if (data.pricing_type === 'fixed_price') {
            requirePaymentMoney(data.local_price?.amount, data.local_price?.currency ?? '', 18)
            // A withdrawal in a token that is not a dollar (ETH, EURC, USDe) has no
            // destination amount to send: its charge stores '0' and the API books
            // what Rhino delivered. Every other zero stays refused.
            const noDestinationAmount =
                data.transactionType === 'WITHDRAW' &&
                data.requestProps?.tokenAmount === '0' &&
                !isStableCoin(data.requestProps.tokenSymbol)
            if (data.requestProps?.tokenAmount !== undefined && !noDestinationAmount)
                requirePaymentMoney(
                    data.requestProps.tokenAmount,
                    data.requestProps.tokenSymbol,
                    data.requestProps.tokenDecimals
                )
        }
        // The demo interceptor is invoked explicitly BEFORE apiFetch so the
        // demo store gets the exact JSON payload shape (intentional mapping —
        // parseBody now degrades gracefully for FormData callers that skip
        // this, but this keeps the recorded charge exact). Lazy import keeps
        // the demo module out of this service's module graph on web/tests.
        if (isDemoMode()) {
            const { demoRespond } = await import('@/utils/demo-api')
            // pass the charge data so the demo store captures the real amount.
            return (await demoRespond('/charges', { method: 'POST', body: JSON.stringify(data) })).json()
        }

        /*
         * Multipart is used ONLY when a real file rides along. Everything else
         * goes as JSON through apiFetch so a tokenless native session (legacy
         * cookie-jar auth) gets the native-transport cookie fallback — FormData
         * can't cross the native bridge (see native-http.ts), so the multipart
         * path silently sent such POSTs with no auth at all.
         */
        const attachment: unknown = data.attachment
        const hasFileAttachment = attachment instanceof File || attachment instanceof Blob
        if (!hasFileAttachment) {
            const response = await apiFetch('/charges', {
                method: 'POST',
                body: JSON.stringify(data),
            })
            if (!response.ok) {
                throw await apiErrorFromResponse(response, 'Failed to create charge')
            }
            return validateNumericResponse(await response.json())
        }

        const formData = new FormData()

        Object.entries(data).forEach(([key, value]) => {
            if (value !== undefined) {
                // check if the value is an object and not a File/Blob
                if (typeof value === 'object' && !(value instanceof File) && !(value instanceof Blob)) {
                    formData.append(key, JSON.stringify(value))
                } else {
                    formData.append(key, value)
                }
            }
        })

        const response = await apiFetch('/charges', {
            method: 'POST',
            body: formData,
        })

        if (!response.ok) {
            throw await apiErrorFromResponse(response, 'Failed to create charge')
        }

        return validateNumericResponse(await response.json())
    },

    get: async (id: string): Promise<TRequestChargeResponse> => {
        const response = await serverFetch(`/request-charges/${id}?checkout=hold`, {
            method: 'GET',
        })

        if (!response.ok) {
            throw new Error(`Failed to fetch charge: ${response.statusText}`)
        }

        return validateNumericResponse(jsonParse(await response.text())) as TRequestChargeResponse
    },

    /** The requestee sets the amount of an open-amount request before paying it. */
    setAmount: async (id: string, amount: string): Promise<void> => {
        requirePaymentMoney(amount, 'USD', 6)
        const response = await serverFetch(`/charges/${id}/amount`, {
            method: 'PATCH',
            body: JSON.stringify({ amount }),
        })

        if (!response.ok) {
            throw await apiErrorFromResponse(response, 'Failed to set the request amount')
        }
    },

    cancel: async (id: string): Promise<void> => {
        const response = await serverFetch(`/charges/${id}`, {
            method: 'DELETE',
        })

        if (!response.ok) {
            throw new Error(`Failed to cancel charge: ${response.statusText}`)
        }
    },

    createPayment: async ({
        chargeId,
        chainId,
        hash,
        tokenAddress,
        payerAddress,
        sourceChainId,
        sourceTokenAddress,
        sourceTokenSymbol,
    }: {
        chargeId: string
        chainId: string
        hash: string
        tokenAddress: string
        payerAddress: string
        sourceChainId?: string
        sourceTokenAddress?: string
        sourceTokenSymbol?: string
    }): Promise<PaymentCreationResponse> => {
        const response = await apiFetch(`/charges/${chargeId}/payments`, {
            method: 'POST',
            // The write the whole flow hinges on: funds have already moved
            // on-chain when this fires. The 20s default abort has fired while
            // the API had long since committed (Vercel proxy cold-start ate
            // the budget — TASK-19581), which reads as a failed withdrawal.
            // Give bookkeeping room to succeed instead of surfacing Retry.
            timeoutMs: 30_000,
            body: JSON.stringify({
                chainId,
                hash,
                tokenAddress,
                payerAddress,
                sourceChainId,
                sourceTokenAddress,
                sourceTokenSymbol,
            }),
        })

        if (!response.ok) {
            throw new Error(`Failed to create payment: ${response.statusText}`)
        }

        return validateNumericResponse(await response.json())
    },
}
