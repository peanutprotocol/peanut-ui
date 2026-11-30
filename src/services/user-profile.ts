import type { UserProfileWire } from '@/utils/residence-profile'
import { anyRecord, list, narrow, optional, record, text, type Narrowed } from '@/utils/json-shape'

const PROFILE = record({
    user: record({ userId: text }),
    accounts: list(record({ type: text })),
    rails: list(anyRecord),
    // optional on the type; when present, every list the gates walk must be a list
    capabilities: optional(
        record({
            rails: list(anyRecord),
            nextActions: list(anyRecord),
            restrictions: list(anyRecord),
            routes: optional(list(anyRecord)),
            features: optional(anyRecord),
        })
    ),
})

/**
 * The body of GET /users/me: the fields every screen reads. `response.json()`
 * is untyped: without this check a `{}`, a body without its lists, or a list
 * of the wrong type became a logged-in user with missing fields, and every
 * screen crashed on `user.userId`, `accounts.some` or `capabilities.rails.some`
 * (Release 171 chaos test).
 */
export const parseUserProfile = (value: unknown): Narrowed<UserProfileWire> => narrow(value, PROFILE)
