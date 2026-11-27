import { verificationDrawerQuery, type AccountCurrency } from '@/features/verification/verificationDrawerParams'
import { HOME_VERIFICATION_PATH, type AccountStep, type ActivityStatusRow } from './homeVerification'

/** Where an Activity row's tap goes: Verification, with the row's drawer open (spec 6.2). */
export function activityRowHref(row: ActivityStatusRow): string {
    const drawer =
        row.kind === 'card'
            ? verificationDrawerQuery('card')
            : verificationDrawerQuery('account', row.account.currency as AccountCurrency)
    return `${HOME_VERIFICATION_PATH}?${drawer}`
}

/** Where the card's "See details" goes: the account's drawer, on Home. */
export function accountStepDetailsHref(step: AccountStep): string {
    return `/home?${verificationDrawerQuery('account', step.account.currency as AccountCurrency)}`
}
