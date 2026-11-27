import type { AccountCurrency } from '@/features/verification/verificationDrawerParams'
import { verificationDrawerQuery, verificationHref } from '@/features/verification/verificationRoutes'
import type { AccountStep, ActivityStatusRow } from './homeVerification'

/** Where an Activity row's tap goes: Verification, with the row's drawer open (spec 6.2). */
export function activityRowHref(row: ActivityStatusRow): string {
    return row.kind === 'card'
        ? verificationHref('card')
        : verificationHref('account', row.account.currency as AccountCurrency)
}

/** Where the card's "See details" goes: the account's drawer, on Home. */
export function accountStepDetailsHref(step: AccountStep): string {
    return `/home?${verificationDrawerQuery('account', step.account.currency as AccountCurrency)}`
}
