import type { ApiUser } from './users'
import { anyRecord, list, narrow, optional, record, text, type Narrowed } from '@/utils/json-shape'

const PROFILE = record({
    userId: text,
    username: text,
    accounts: list(record({ identifier: text, type: text })),
    badges: optional(list(anyRecord)),
})

/**
 * The body of GET /users/username/:username: the fields that decide where a
 * payment goes. `response.json()` is untyped: without this check a `{}` or a
 * profile without `accounts` crashed the send screen on `accounts.find`
 * (Release 171 chaos test).
 */
export const parsePublicProfile = (value: unknown): Narrowed<ApiUser> => narrow(value, PROFILE)
