import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'
import type { NotificationPermissionState } from '@/services/onesignal/types'

/** The OS answer last reported to the API. */
export type PushPermission = 'granted' | 'denied' | 'dismissed'

// the in-app notifications PAGE is gone; what stays is the unread badge and
// mark-read plumbing the support drawer and bottom nav rely on
export type NotificationPreferences = {
    /** Important alerts: payments, account and security pushes. */
    push: boolean
    /** The whole email channel; the app no longer changes it. */
    email: boolean
    /** Offers and perks: marketing pushes, the user's own opt-in. */
    marketingPush: boolean
    /** Email updates: setup tips and news by email. Account emails always go out. */
    emailUpdates: boolean
    pushPermission: PushPermission | null
}

export type PreferenceChanges = Partial<Omit<NotificationPreferences, 'email' | 'pushPermission'>> & {
    pushPermission?: PushPermission
}

/** A prompt closed without an answer, or one that never opened, leaves the OS at `default`. */
export const toPushPermission = (state: NotificationPermissionState): PushPermission =>
    state === 'default' ? 'dismissed' : state

const PUSH_PERMISSIONS: readonly unknown[] = ['granted', 'denied', 'dismissed', null]

/**
 * The API always answers with every choice. A body missing one is a broken answer, never "all off":
 * a screen that showed it would claim choices the user never made (Release 171 chaos test).
 */
const preferencesDecoder = customDecoder<NotificationPreferences>('NotificationPreferences', (body) => {
    if (!isRecord(body)) return null
    const complete =
        typeof body.push === 'boolean' &&
        typeof body.email === 'boolean' &&
        typeof body.marketingPush === 'boolean' &&
        typeof body.emailUpdates === 'boolean' &&
        PUSH_PERMISSIONS.includes(body.pushPermission)
    if (!complete) return null
    return {
        push: body.push,
        email: body.email,
        marketingPush: body.marketingPush,
        emailUpdates: body.emailUpdates,
        pushPermission: body.pushPermission as PushPermission | null,
    }
})

const unreadCountDecoder = customDecoder<{ count: number }>('NotificationUnreadCount', (body) =>
    isRecord(body) && typeof body.count === 'number' && Number.isFinite(body.count) ? { count: body.count } : null
)

const markReadDecoder = customDecoder<Record<string, unknown>>('NotificationMarkRead', (body) =>
    isRecord(body) ? body : null
)

export const notificationsApi = {
    async getPreferences(): Promise<NotificationPreferences> {
        const response = await serverFetch('/notifications/preferences', { method: 'GET' })
        if (!response.ok) throw new Error('Could not load notification preferences')
        const decoded = await decodeApiResponse(response, preferencesDecoder, {
            route: '/notifications/preferences',
            method: 'GET',
            fallbackMessage: 'Could not load notification preferences: incomplete answer',
        })
        if (!decoded.ok) throw new Error('Could not load notification preferences: incomplete answer')
        return decoded.data
    },
    /** Saves only the choices passed and answers with all of them. */
    async savePreferences(changes: PreferenceChanges, expectedUserId?: string): Promise<NotificationPreferences> {
        const response = await serverFetch('/notifications/preferences', {
            method: 'PUT',
            body: JSON.stringify({ ...changes, ...(expectedUserId && { expectedUserId }) }),
        })
        if (!response.ok) throw new Error('Could not save notification preferences')
        const decoded = await decodeApiResponse(response, preferencesDecoder, {
            route: '/notifications/preferences',
            method: 'PUT',
            fallbackMessage: 'Could not save notification preferences: incomplete answer',
        })
        if (!decoded.ok) throw new Error('Could not save notification preferences: incomplete answer')
        return decoded.data
    },
    /** Pass a category (e.g. 'support') to count only that category's unread rows. */
    async unreadCount(category?: string, signal?: AbortSignal): Promise<{ count: number }> {
        const query = category ? `?category=${encodeURIComponent(category)}` : ''
        const response = await serverFetch(`/notifications/unread-count${query}`, {
            method: 'GET',
            signal,
            // The optional badge keeps its cached value when this GET times out.
            // API timing events and a Sentry breadcrumb retain the diagnostic.
            silentTimeout: true,
        })
        if (!response.ok) throw new Error('failed to fetch unread count')
        const decoded = await decodeApiResponse(response, unreadCountDecoder, {
            route: '/notifications/unread-count',
            method: 'GET',
            fallbackMessage: 'failed to fetch unread count',
        })
        if (!decoded.ok) throw new Error('failed to fetch unread count')
        return decoded.data
    },

    async markRead(ids: string[]) {
        const response = await serverFetch('/notifications/mark-read', {
            method: 'POST',
            body: JSON.stringify({ ids }),
        })
        if (!response.ok) throw new Error('failed to mark read')
        const decoded = await decodeApiResponse(response, markReadDecoder, {
            route: '/notifications/mark-read',
            method: 'POST',
            fallbackMessage: 'failed to mark read',
        })
        if (!decoded.ok) throw new Error('failed to mark read')
        return decoded.data
    },

    /**
     * Mark every unread row in a category as read. Used by the support drawer,
     * which never sees the row ids — the conversation itself lives in Crisp.
     */
    async markAllRead(category: string) {
        const response = await serverFetch('/notifications/mark-read', {
            method: 'POST',
            body: JSON.stringify({ category }),
        })
        if (!response.ok) throw new Error('failed to mark read')
        const decoded = await decodeApiResponse(response, markReadDecoder, {
            route: '/notifications/mark-read',
            method: 'POST',
            fallbackMessage: 'failed to mark read',
        })
        if (!decoded.ok) throw new Error('failed to mark read')
        return decoded.data
    },
}
