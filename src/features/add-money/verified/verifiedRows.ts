import type { AddMoneyPickerMethod, AddMoneyRowStates, BankRowState } from '@/features/add-money/addMoneyMethods'
import type { StatusWord } from '@/features/kyc-features/report'
import type { IdentityVerificationStatus } from '@/types/capabilities'

/**
 * "ID verified": where every first-time ID check ends once approved, with the ways to add money (add-money
 * proposal, rules 1-3). The bank_ready push and the reminder open it again with `?variant=bank-ready`.
 */
export const VERIFIED_PAGE_PATH = '/verified'
export const VERIFIED_PAGE_VARIANTS = ['verified', 'bank-ready'] as const
export type VerifiedPageVariant = (typeof VERIFIED_PAGE_VARIANTS)[number]
/** where a check opened from a task (the card's funding step) goes back to: its rows and "Not now" go there */
export const RETURN_TO_PARAM = 'returnTo'

export const verifiedPagePath = (returnTo: string | null): string =>
    returnTo ? `${VERIFIED_PAGE_PATH}?${new URLSearchParams({ [RETURN_TO_PARAM]: returnTo })}` : VERIFIED_PAGE_PATH

/** how long the rows may wait for the accounts to open after approval, as the old "Setting up account" modal waited */
export const VERIFIED_ROWS_SETTLE_MS = 30_000

/**
 * What each shown row reads, for the page's events: a local transfer's status word, the bank row's word or kind
 * (`works`, `not-asked`, `unknown`), `unknown` for a row with no answer yet. Crypto always works and is left out.
 */
export type RowStateName = StatusWord | Exclude<BankRowState['kind'], 'status'> | 'unknown'

export function rowStates(
    methods: readonly AddMoneyPickerMethod[],
    rows: AddMoneyRowStates
): Partial<Record<AddMoneyPickerMethod, RowStateName>> {
    const state = (method: AddMoneyPickerMethod): RowStateName => {
        if (method === 'bank') return rows.bank.kind === 'status' ? rows.bank.word : rows.bank.kind
        return rows[method === 'ars' ? 'ars' : 'pix'].word ?? 'unknown'
    }
    return Object.fromEntries(methods.filter((method) => method !== 'crypto').map((method) => [method, state(method)]))
}

/** the rows have their answer: none still opens (Getting ready) or waits for its first read */
export const rowsSettled = (states: Partial<Record<AddMoneyPickerMethod, RowStateName>>) =>
    !Object.values(states).some((state) => state === 'getting_ready' || state === 'unknown')

/**
 * The value the page's events send for a row. Funnels read the values the page sent before TASK-25133, so a row's
 * state maps back to them: `loading` while it opens or has no answer (until `settled`, the wait after approval),
 * `ready`, `open` (its tap opens it), `review`, `action`, `refused`. `closed`, `paused`, `waitlist` and `before-id-check`
 * are new.
 */
export type VerifiedEventState =
    | 'loading'
    | 'ready'
    | 'open'
    | 'review'
    | 'action'
    | 'refused'
    | 'closed'
    | 'paused'
    | 'waitlist'
    | 'before-id-check'

export function verifiedEventState(state: RowStateName, settled: boolean): VerifiedEventState {
    switch (state) {
        case 'available':
        case 'works':
            return 'ready'
        case 'not_set_up':
        case 'not-asked':
        // a row not offered here opens the bank hub, which says why
        case 'not_available':
            return 'open'
        case 'getting_ready':
            return settled ? 'review' : 'loading'
        case 'under_review':
            return 'review'
        case 'action_needed':
            return 'action'
        case 'not_approved':
            return 'refused'
        case 'closed':
        case 'paused':
        case 'waitlist':
        case 'before-id-check':
            return state
        case 'unknown':
            return settled ? 'open' : 'loading'
    }
}

/** each shown row's event value, by method */
export const verifiedEventStates = (states: Partial<Record<AddMoneyPickerMethod, RowStateName>>, settled: boolean) =>
    Object.fromEntries(
        Object.entries(states).map(([method, state]) => [method, verifiedEventState(state, settled)])
    ) as Partial<Record<AddMoneyPickerMethod, VerifiedEventState>>

// an approval this tab just saw: the page opens before the user read catches up, which may still say
// action_required or not_started (Chip on #4317). Session storage, gone with the tab; no personal data.
const APPROVED_AT_KEY = 'peanut:verified-approved-at'
const APPROVAL_FRESH_MS = 2 * 60_000

/** called by every route onto the page at the approval it saw */
export function markIdentityApproved() {
    try {
        window.sessionStorage.setItem(APPROVED_AT_KEY, String(Date.now()))
    } catch {
        // private mode: the page waits for the user read only while it says processing
    }
}

/** whether this tab saw an approval in the last two minutes */
export function identityJustApproved(): boolean {
    try {
        const at = Number(window.sessionStorage.getItem(APPROVED_AT_KEY))
        return !!at && Date.now() - at < APPROVAL_FRESH_MS
    } catch {
        return false
    }
}

/**
 * Whether the page may say "verified": only to a verified identity. While the user read lags an approval (it says
 * processing, or this tab just saw the approval) the page waits; once the wait is over, or for anyone else, it
 * leaves for Home. `undefined`: the user is not read yet, or carries no status.
 */
export function verifiedPageAccess(
    status: IdentityVerificationStatus | undefined,
    settled: boolean,
    justApproved = false
): 'show' | 'wait' | 'leave' {
    if (status === 'verified') return 'show'
    // no status (the read failed or carries none) or one that lags the approval: wait, then leave like anyone else
    if (!settled && (status === undefined || status === 'processing' || justApproved)) return 'wait'
    return 'leave'
}

// One visit: from opening the page until leaving it any way but a row. A row's way back (its return path, or Back
// to the page's own history entry) carries a one-time token; only that way back is the same visit. Any other opening (Home, a link, the
// bank-ready reminder) has no token, so it is a new visit even if a row's flow was abandoned (Chip on #4317).
const ROW_RETURN_KEY = 'peanut:verified-row-return'
export const VISIT_PARAM = 'visit'

/**
 * A fresh one-time token for a row's way back, and the return path that carries it. The page also writes the
 * token onto its own history entry, because Back returns to that entry, not to the return path (Chip on #4317).
 */
export function rowReturn(variant: VerifiedPageVariant): { token: string; path: string } {
    const token = String(Date.now())
    try {
        window.sessionStorage.setItem(ROW_RETURN_KEY, token)
    } catch {
        // private mode: the return counts as a new visit
    }
    const params = new URLSearchParams(variant === 'bank-ready' ? { variant } : {})
    params.set(VISIT_PARAM, token)
    return { token, path: `${VERIFIED_PAGE_PATH}?${params}` }
}

/** whether this opening is a row's way back (its token matches the one stored); a token works once */
export function returningFromRow(token: string | null): boolean {
    try {
        const stored = window.sessionStorage.getItem(ROW_RETURN_KEY)
        if (!token || token !== stored) return false
        window.sessionStorage.removeItem(ROW_RETURN_KEY)
        return true
    } catch {
        return false
    }
}
