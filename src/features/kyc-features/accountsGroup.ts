import type { FeatureReport } from '@/types/capabilities'
import { accountEntry, offeredStatusWord, type StatusWord } from './report'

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
    'waitlist',
    'not_approved',
]

/** One pill for a group: the best state among its members. Null when no member is shown. */
export function groupWord(words: readonly (StatusWord | null)[]): StatusWord | null {
    return GROUP_ORDER.find((word) => words.includes(word)) ?? null
}

/**
 * The Accounts pill (spec 4.3): the best state among the transfers and the bank accounts the user
 * asked for. A bank account is asked for once the user holds it or its currency is past "Not set
 * up"; before any request, USD and EUR stand for the bank accounts. A currency the provider
 * approved counts as Available before the user sets up its standing account: the approval is the news.
 *
 * `held` is the word of each standing account the user holds, by currency (`heldAccountWord`).
 */
export function accountsGroupWord(
    report: FeatureReport,
    held: Readonly<Partial<Record<string, StatusWord>>> = {}
): StatusWord | null {
    const transfers = TRANSFER_CURRENCIES.map(
        (currency) => held[currency] ?? offeredStatusWord(accountEntry(report, 'local', currency))
    )
    return groupWord([...transfers, ...askedBankAccounts(report, held).map(({ word }) => word)])
}

/**
 * The bank accounts the user asked for, each with its word: the ones held or past "Not set up",
 * else USD and EUR before any request. The Accounts pill and the Add money bank row read them.
 */
export function askedBankAccounts(
    report: FeatureReport,
    held: Readonly<Partial<Record<string, StatusWord>>> = {}
): { currency: string; word: StatusWord | null }[] {
    const bank = [...MAIN_BANK_CURRENCIES, ...OTHER_BANK_CURRENCIES].map((currency) => ({
        currency,
        word: held[currency] ?? offeredStatusWord(accountEntry(report, 'bank', currency)),
    }))
    const asked = bank.filter(({ word }) => word !== null && word !== 'not_set_up')
    return asked.length ? asked : bank.slice(0, MAIN_BANK_CURRENCIES.length)
}
