import type { StatusWord } from './report'

/** The catalog key of each word, one key per word; four reuse the strings the app already has (spec 8.1). */
export const STATUS_WORD_KEYS = {
    available: 'kyc.setup.available',
    getting_ready: 'verification.status.gettingReady',
    under_review: 'depositAccounts.list.badgeUnderReview',
    action_needed: 'kyc.actionNeeded',
    not_approved: 'verification.status.notApproved',
    not_set_up: 'verification.status.notSetUp',
    not_available: 'depositAccounts.list.badgeNotOffered',
    closed: 'verification.status.closed',
    paused: 'verification.status.paused',
    waitlist: 'verification.status.waitlist',
} as const satisfies Record<StatusWord, string>
