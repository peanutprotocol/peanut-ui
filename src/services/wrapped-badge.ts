import type { paths } from '@/types/api.generated'
import { serverFetch } from '@/utils/api-fetch'

export type WrappedBadgeCode = paths['/badge/wrapped']['post']['requestBody']['content']['application/json']['code']

/** Puts the member's Wrapped badge on their profile. The server keeps the first one. Quiet: the next replay tries again. */
export async function claimWrappedBadge(code: WrappedBadgeCode): Promise<boolean> {
    try {
        const response = await serverFetch('/badge/wrapped', { method: 'POST', body: JSON.stringify({ code }) })
        return response.ok
    } catch {
        return false
    }
}
