import type { DepositRules } from './types'

/**
 * `depositAccounts` key for who to share an account's details with, as its terms say (TASK-24913): only the holder
 * (a Texas resident's USD), businesses but not individuals (EUR, GBP, COP), or anyone.
 */
export function payersSubheadingKey(rules?: DepositRules) {
    if (rules?.thirdPartyIndividual?.policy !== 'unavailable') return 'claim.subheading'
    return rules.thirdPartyBusiness === 'unavailable' ? 'claim.subheadingOwnAccounts' : 'claim.subheadingBusinessPayers'
}
