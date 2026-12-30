import { ApiError } from '@/services/api-error'
import { customDecoder, decodeApiResponseOrThrow } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { UnlockBindRefusedError } from '@/utils/unlock-bind-refused'

const PATH = '/users/kyc-gate/unlock-payment'

// a custom decoder until the synced OpenAPI snapshot carries this route
const CHARGE_DECODER = customDecoder(`POST ${PATH}`, (body) => {
    const chargeId = (body as { chargeId?: unknown } | null)?.chargeId
    return typeof chargeId === 'string' ? { chargeId } : null
})

/** The person picked "Pay Peanut" before the ID check: the charge to pay. The API makes it once; a repeat answers it again. */
export async function openUnlockPayment(): Promise<{ chargeId: string }> {
    return decodeApiResponseOrThrow(await apiFetch(PATH, { method: 'POST' }), CHARGE_DECODER, {
        route: PATH,
        method: 'POST',
        fallbackMessage: 'Failed to open the unlock payment',
    })
}

const HOLD_PATH = `${PATH}/hold`
const HOLD_DECODER = customDecoder(`POST ${HOLD_PATH}`, (body) => {
    const amountUsd = (body as { amountUsd?: unknown } | null)?.amountUsd
    return typeof amountUsd === 'string' && Number(amountUsd) > 0 ? { amountUsd } : null
})

/**
 * The API lets one device of a person pay from the balance at a time. Asked for right before the payment is signed;
 * answers what is left to pay, or null while another payment is on its way.
 */
export async function holdUnlockPayment(
    chargeId: string,
    holdId: string
): Promise<{ amountUsd: string } | 'unsupported' | null> {
    const body = JSON.stringify({ chargeId, holdId, version: 2 })
    const headers = { 'Content-Type': 'application/json' }
    try {
        return await decodeApiResponseOrThrow(
            await apiFetch(HOLD_PATH, { method: 'POST', headers, body }),
            HOLD_DECODER,
            {
                route: HOLD_PATH,
                method: 'POST',
                fallbackMessage: 'Failed to hold the unlock payment',
            }
        )
    } catch (error) {
        if (error instanceof ApiError && error.status === 404) return 'unsupported'
        if (error instanceof ApiError && error.status === 409) return null
        throw error
    }
}

/** Gives the hold back: this device is sure that it sent nothing. */
export async function releaseUnlockPayment(holdId: string): Promise<void> {
    const response = await apiFetch(`${HOLD_PATH}/${holdId}`, { method: 'DELETE' })
    if (!response.ok && response.status !== 404) throw new Error('Failed to give the unlock payment back')
}

export async function bindUnlockOperation(chargeId: string, holdId: string, userOpHash: string): Promise<void> {
    const response = await apiFetch(`${HOLD_PATH}/${holdId}/operation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chargeId, userOpHash }),
    })
    if (response.status === 409) throw new UnlockBindRefusedError()
    if (!response.ok) throw new Error('Could not reserve the operation')
}
