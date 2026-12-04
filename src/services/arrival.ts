import { decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import type { paths } from '@/types/api.generated'

type ArrivalResponse = paths['/users/me/arrival']['post']['responses'][200]['content']['application/json']
export type ArrivalPrompt = NonNullable<ArrivalResponse['prompt']>

const ARRIVAL_DECODER = openApiDecoder('POST /users/me/arrival')

/**
 * Reports the country the app opened in (TASK-23251). The backend records the
 * visit and answers which arrival prompt to show, or null; it answers a
 * prompt once, so the caller shows whatever comes back.
 */
export async function reportArrival(country: string): Promise<ArrivalPrompt | null> {
    const response = await apiFetch('/users/me/arrival', { method: 'POST', body: JSON.stringify({ country }) })
    const body = await decodeApiResponseOrThrow(response, ARRIVAL_DECODER, {
        route: '/users/me/arrival',
        method: 'POST',
        fallbackMessage: 'Could not report the arrival country',
    })
    return body.prompt
}
