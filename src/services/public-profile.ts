import type { ApiUser } from './users'
import { isRecord } from '@/utils/is-record'

const isAccount = (value: unknown) =>
    isRecord(value) && typeof value.identifier === 'string' && typeof value.type === 'string'

/**
 * The body of GET /users/username/:username, or null when it does not have
 * that shape. `response.json()` is untyped: without this check a `{}` or a
 * profile without `accounts` crashed the send screen on `accounts.find`
 * (Release 171 chaos test).
 *
 * It checks the fields that decide where a payment goes and returns the body
 * itself, so the profile's other fields still reach their readers.
 */
export function parsePublicProfile(value: unknown): ApiUser | null {
    if (!isRecord(value) || typeof value.userId !== 'string' || typeof value.username !== 'string') return null
    if (!Array.isArray(value.accounts) || !value.accounts.every(isAccount)) return null
    if (value.badges !== undefined && !Array.isArray(value.badges)) return null
    return value as unknown as ApiUser
}
