import { isAcquisitionSlug } from '@/features/tracked-links/contract'
import { toInviteCode } from './invite-code.utils'

/**
 * Where an install reads its inviter from, strongest first: a link the person opened, the Play install
 * referrer, the clipboard hand-off, then the value an earlier screen stored. Android and iOS share this order
 * (TASK-25291); invite-stash.ts stores the winner and registration clears it once /invites/accept consumed it.
 */
export const INVITE_HANDOFF_SOURCES = ['deep_link', 'install_referrer', 'clipboard', 'stored'] as const
export type InviteHandoffSource = (typeof INVITE_HANDOFF_SOURCES)[number]
/** The sources that write the stash; `stored` is what they leave behind. */
export type WrittenInviteSource = Exclude<InviteHandoffSource, 'stored'>

export type InviteHandoff = { code: string; source: InviteHandoffSource }

/** An invite code or username only, so an email, phone or url can never travel as an inviter. */
export function handoffInviteCode(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    // the api still resolves the spaced legacy shape `ALICE INVITES YOU`, and printed qr codes end in `?`
    const code = toInviteCode(raw).replace(/\s+/g, '').replace(/\?+$/, '')
    return isAcquisitionSlug(code) ? code : null
}

/** The inviter of the strongest source that carries a valid code, or null. */
export function resolveInviteHandoff(candidates: Partial<Record<InviteHandoffSource, unknown>>): InviteHandoff | null {
    for (const source of INVITE_HANDOFF_SOURCES) {
        const code = handoffInviteCode(candidates[source])
        if (code) return { code, source }
    }
    return null
}
