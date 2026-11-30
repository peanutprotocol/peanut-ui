import type { paths } from '@/types/api.generated'
import { decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'

type BadgeCatalogResponse = paths['/badge/catalog']['get']['responses'][200]['content']['application/json']

export type BadgeCatalogEntry = BadgeCatalogResponse['badges'][number]
export type BadgeUnlockRequirement = BadgeCatalogEntry['unlock']

const BADGE_CATALOG_DECODER = openApiDecoder('GET /badge/catalog')

// the caller's query key carries the locale, so ask for that language
// explicitly: before the startup locale applies, callApi sends no
// accept-language and the api would answer in the stored locale
export async function getBadgeCatalog(locale: string): Promise<BadgeCatalogEntry[]> {
    const response = await apiFetch('/badge/catalog', { method: 'GET', headers: { 'Accept-Language': locale } })
    const body = await decodeApiResponseOrThrow(response, BADGE_CATALOG_DECODER, {
        route: '/badge/catalog',
        method: 'GET',
        fallbackMessage: 'Failed to load badge catalog',
    })
    return body.badges
}
