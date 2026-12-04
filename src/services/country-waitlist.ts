import { apiFetch } from '@/utils/api-fetch'
import { decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'

export type CountryWaitlistFlow = 'add' | 'withdraw' | 'send' | 'claim'
export type CountryWaitlistState = { joinedAt: string | null }

const getCountryWaitlistDecoder = openApiDecoder('GET /users/country-waitlist/{countryCode}/{flow}')
const postCountryWaitlistDecoder = openApiDecoder('POST /users/country-waitlist/{countryCode}/{flow}')

export async function countryWaitlist(
    countryCode: string,
    flow: CountryWaitlistFlow,
    method: 'GET' | 'POST'
): Promise<CountryWaitlistState> {
    const response = await apiFetch(`/users/country-waitlist/${encodeURIComponent(countryCode)}/${flow}`, { method })
    return decodeApiResponseOrThrow(
        response,
        method === 'GET' ? getCountryWaitlistDecoder : postCountryWaitlistDecoder,
        {
            route: '/users/country-waitlist/{countryCode}/{flow}',
            method,
            fallbackMessage: 'Could not update the waitlist',
        }
    )
}
