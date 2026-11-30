import type { UserProfileWire } from '@/utils/residence-profile'
import { anyRecord, list, narrow, optional, record, text, type Narrowed } from '@/utils/json-shape'

const NAMED = record({ code: text, name: text })

// the rails the user holds, as the rail screens read them
const USER_RAIL = record({
    id: text,
    railId: text,
    status: text,
    rail: record({
        id: text,
        provider: NAMED,
        method: record({ code: text, name: text, country: text, currency: text }),
    }),
})

// a rail as the gates and the add-money lists read it
const RAIL_CAPABILITY = record({
    id: text,
    provider: text,
    method: text,
    channel: text,
    country: text,
    currency: text,
    status: text,
    operations: optional(anyRecord),
    blockingActions: optional(list(text)),
    hintActions: optional(list(text)),
})

const PROFILE = record({
    user: record({ userId: text }),
    accounts: list(record({ type: text })),
    rails: list(USER_RAIL),
    // optional on the type; when present, every list the gates walk must be a list
    capabilities: optional(
        record({
            rails: list(RAIL_CAPABILITY),
            // `purpose` is telemetry only, and fixtures leave it out
            nextActions: list(record({ key: text, kind: text, purpose: optional(text) })),
            restrictions: list(record({ code: text, affectedRailIds: list(text), userMessage: text })),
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
