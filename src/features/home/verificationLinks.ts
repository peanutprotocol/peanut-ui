import type { AccountCurrency } from '@/features/verification/verificationDrawerParams'
import { verificationDrawerQuery } from '@/features/verification/verificationRoutes'
import type { AccountStep } from './homeVerification'

/** Where the card's "See details" goes: the account's drawer, on Home. */
export function accountStepDetailsHref(step: AccountStep): string {
    return `/home?${verificationDrawerQuery('account', step.account.currency as AccountCurrency)}`
}
