import { type PointsInvite } from '@/services/services.types'

/**
 * The name to show for an invitee. The API already applies their showFullName
 * choice: fullName is their username when they hid their name (TASK-24090).
 * Null for an invitee who never finished signup.
 */
export const inviteeDisplayName = (invite: Pick<PointsInvite, 'fullName' | 'username'>): string | null =>
    invite.fullName || invite.username
