import type { FeatureReport } from '@/types/capabilities'
import { accountEntry, statusWord, unheldAccountWord, type StatusWord } from './report'

/** The bank currencies in the user's name, the ones a user is asked about first. */
export const MAIN_BANK_CURRENCIES = ['USD', 'EUR'] as const
/**
 * The bank currencies listed as "Other currencies". One constant until Aleks and Hugo rule which
 * currencies are in the user's name (spec 9.1).
 */
export const OTHER_BANK_CURRENCIES = ['GBP', 'MXN', 'COP'] as const
/** The local transfers, each for the residence that gets it. */
export const TRANSFER_CURRENCIES = ['ARS', 'BRL'] as const

/** The best state first: the order the Accounts group pill reads (spec 4.3). */
const GROUP_ORDER: readonly StatusWord[] = [
    'available',
    'action_needed',
    'under_review',
    'getting_ready',
    'not_set_up',
    'not_approved',
]

/** One pill for a group: the best state among its members. Null when no member is shown. */
export function groupWord(words: readonly (StatusWord | null)[]): StatusWord | null {
    return GROUP_ORDER.find((word) => words.includes(word)) ?? null
}

/**
 * The Accounts pill (spec 4.3): the best state among the transfers and the bank accounts the user
 * asked for. A bank account is asked for once the user holds it or its currency is past "Not set
 * up"; before any request, USD and EUR stand for the bank accounts. An approved currency with no
 * standing account reads "Not set up", as its row does (`unheldAccountWord`): no account exists yet.
 *
 * `held` is the word of each standing account the user holds, by currency (`heldAccountWord`).
 */
export function accountsGroupWord(
    report: FeatureReport,
    held: Readonly<Partial<Record<string, StatusWord>>> = {}
): StatusWord | null {
    const bank = [...MAIN_BANK_CURRENCIES, ...OTHER_BANK_CURRENCIES].map(
        (currency) => held[currency] ?? unheldAccountWord(accountEntry(report, 'bank', currency))
    )
    const asked = bank.filter((word) => word !== null && word !== 'not_set_up')
    const transfers = TRANSFER_CURRENCIES.map(
        (currency) => held[currency] ?? statusWord(accountEntry(report, 'local', currency))
    )
    return groupWord([...transfers, ...(asked.length ? asked : bank.slice(0, MAIN_BANK_CURRENCIES.length))])
}
