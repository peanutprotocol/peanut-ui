import type { DepositMatching } from './types'

/** Before issuance only the currency's usual holder is known. Issued details take precedence. */
const PROVIDER_NAMED_CURRENCIES: readonly string[] = ['GBP']

export function accountHolder(currency: string, known?: DepositMatching['nameOnAccount']): 'user' | 'provider' {
    if (known === 'user' || known === 'provider') return known
    return PROVIDER_NAMED_CURRENCIES.includes(currency) ? 'provider' : 'user'
}
