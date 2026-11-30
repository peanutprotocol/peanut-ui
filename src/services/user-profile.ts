import type { UserProfileWire } from '@/utils/residence-profile'
import { isRecord } from '@/utils/is-record'

const isRecordList = (value: unknown) => Array.isArray(value) && value.every(isRecord)
const isOptionalRecordList = (value: unknown) => value === undefined || isRecordList(value)

/** `capabilities` is optional on the type; when present, every list the gates walk must be a list. */
function isCapabilities(value: unknown): boolean {
    if (value === undefined) return true
    if (!isRecord(value)) return false
    if (!isRecordList(value.rails) || !isRecordList(value.nextActions) || !isRecordList(value.restrictions))
        return false
    return isOptionalRecordList(value.routes) && (value.features === undefined || isRecord(value.features))
}

/**
 * The body of GET /users/me, or null when it does not have that shape.
 * `response.json()` is untyped: without this check a `{}`, a body without its
 * lists, or a list of the wrong type became a logged-in user with missing
 * fields, and every screen crashed on `user.userId`, `accounts.some` or
 * `capabilities.rails.some` (Release 171 chaos test).
 *
 * It checks the fields every screen reads (the user id, the account and rail
 * lists, the capability lists) and returns the body itself, so the profile's
 * other fields still reach their readers.
 */
export function parseUserProfile(value: unknown): UserProfileWire | null {
    if (!isRecord(value) || !isRecord(value.user) || typeof value.user.userId !== 'string') return null
    if (!Array.isArray(value.accounts) || !value.accounts.every((a) => isRecord(a) && typeof a.type === 'string'))
        return null
    if (!isRecordList(value.rails) || !isCapabilities(value.capabilities)) return null
    return value as unknown as UserProfileWire
}
