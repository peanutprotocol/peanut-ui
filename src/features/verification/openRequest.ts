import { informationRequestHref } from '@/features/information-requests/informationRequestRoutes'
import { TRANSFER_CURRENCIES } from '@/features/kyc-features/accountsGroup'
import { statusWord } from '@/features/kyc-features/report'
import type { FeatureReport } from '@/types/capabilities'
import { ACCOUNT_CURRENCIES } from './verificationDrawerParams'
import { CARD_HREF, verificationHref } from './verificationRoutes'

/**
 * Where `/profile/identity-verification` leads (spec 4.4): pushes and emails send it for a request.
 * Verification with the drawer of the first account that needs a step, else the card screen, which
 * holds the card's step (Home's card task opens it too), else Home, where the ID check's own asks live.
 */
export function openRequestHref(report: FeatureReport | undefined): string {
    if (!report) return '/home'
    const account = ACCOUNT_CURRENCIES.find((currency) => {
        const feature = (TRANSFER_CURRENCIES as readonly string[]).includes(currency) ? 'local' : 'bank'
        const entry = report[feature].accounts[currency]
        return statusWord(entry) === 'action_needed'
    })
    if (account) return verificationHref('account', account)
    if (report.bank.informationRequest?.state === 'open')
        return informationRequestHref(report.bank.informationRequest.id)
    if (statusWord(report.card) === 'action_needed') return CARD_HREF
    return '/home'
}
