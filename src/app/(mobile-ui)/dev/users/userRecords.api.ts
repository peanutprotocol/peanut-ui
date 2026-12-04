import { customDecoder, decodeApiResponse, type ApiDecoder } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'
import type { UserListPage, UserRecord, UserRecordStats, UserSort } from './userRecords.types'

export class UserRecordsError extends Error {
    constructor(
        message: string,
        readonly status: number
    ) {
        super(message)
    }
}

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const userRecordStatsDecoder = customDecoder<UserRecordStats>('UserRecordStats', (body) =>
    isRecord(body) && isFiniteNumber(body.users) && isFiniteNumber(body.signups_7d) && isFiniteNumber(body.kyc_approved)
        ? (body as unknown as UserRecordStats)
        : null
)

const userListPageDecoder = customDecoder<UserListPage>('UserListPage', (body) =>
    isRecord(body) &&
    Array.isArray(body.users) &&
    body.users.every((u) => isRecord(u) && typeof u.user_id === 'string') &&
    (body.next === null || typeof body.next === 'string')
        ? (body as unknown as UserListPage)
        : null
)

const userRecordDecoder = customDecoder<UserRecord>('UserRecord', (body) =>
    isRecord(body) &&
    isRecord(body.user) &&
    Array.isArray(body.user.columns) &&
    isRecord(body.user.row) &&
    Array.isArray(body.sections) &&
    typeof body.schema === 'string' &&
    typeof body.generatedAt === 'string'
        ? (body as unknown as UserRecord)
        : null
)

// Customer PII: keep URLs and bodies out of fetch telemetry.
async function getJson<T>(path: string, route: string, decoder: ApiDecoder<T>): Promise<T> {
    const response = await apiFetch(path, { redactTelemetry: true, callerReportsFailures: true })
    const decoded = await decodeApiResponse(response, decoder, {
        route,
        method: 'GET',
        fallbackMessage: `The request failed (${response.status}).`,
    })
    if (!decoded.ok) {
        if (decoded.kind === 'http') {
            const message =
                decoded.status === 403
                    ? 'Only the Peanut team can open user records. Sign in with your team account.'
                    : decoded.status === 401
                      ? 'Sign in to Peanut to open user records.'
                      : (isRecord(decoded.body) && typeof decoded.body.error === 'string' && decoded.body.error) ||
                        `The request failed (${decoded.status}).`
            throw new UserRecordsError(message, decoded.status)
        }
        throw new UserRecordsError(decoded.error, decoded.status)
    }
    return decoded.data
}

export function fetchUserRecordStats() {
    return getJson('/admin/users/stats', '/admin/users/stats', userRecordStatsDecoder)
}

export function fetchUserList({ query, sort, before }: { query: string; sort: UserSort; before?: string | null }) {
    const params = new URLSearchParams({ sort })
    if (query) params.set('q', query)
    if (before) params.set('before', before)
    return getJson(`/admin/users?${params}`, '/admin/users', userListPageDecoder)
}

export function fetchUserRecord(userId: string) {
    return getJson(`/admin/users/${encodeURIComponent(userId)}`, '/admin/users/:userId', userRecordDecoder)
}
