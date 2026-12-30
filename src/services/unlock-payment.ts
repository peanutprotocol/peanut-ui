import { customDecoder, decodeApiResponseOrThrow } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'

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
