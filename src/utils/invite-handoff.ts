import { toInviteCode } from './invite-code.utils'

/**
 * Where an install reads its inviter from, strongest first: a link the person opened, the Play install
 * referrer, the clipboard hand-off, then an inviter typed on the invite step or a value another screen stored: any
 * hand-off replaces those two. Android and iOS share this order
 * (TASK-25291); invite-stash.ts stores the winner and registration clears it once /invites/accept consumed it.
 */
export const INVITE_HANDOFF_SOURCES = ['deep_link', 'install_referrer', 'clipboard', 'typed', 'stored'] as const
export type InviteHandoffSource = (typeof INVITE_HANDOFF_SOURCES)[number]
/** The sources that write the stash; `stored` is what they leave behind. */
export type WrittenInviteSource = Exclude<InviteHandoffSource, 'stored'>

// new usernames are [a-z0-9]; older ones may hold `.` or `-`, and the api still serves legacy badge codes
// with `_` (touched_grass, irl_nomads). `@`, `/`, `:`, `+` and spaces stay out, so no email, url or phone passes
const INVITE_CODE_PATTERN = /^[a-z0-9_.-]{1,64}$/

/** An invite code or username only, so an email, phone or url can never travel as an inviter. */
export function handoffInviteCode(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    // the api still resolves the spaced legacy shape `ALICE INVITES YOU`, and printed qr codes end in `?`
    const code = toInviteCode(raw).replace(/\s+/g, '').replace(/\?+$/, '')
    return INVITE_CODE_PATTERN.test(code) ? code : null
}

/** Whether an incoming hand-off may replace the stashed inviter; a newer one of the same source may. */
export function handoffOutranks(incoming: WrittenInviteSource, current: InviteHandoffSource | null): boolean {
    return !current || INVITE_HANDOFF_SOURCES.indexOf(incoming) <= INVITE_HANDOFF_SOURCES.indexOf(current)
}
