import { RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import { actionSummaryKey, type ActionSummaryKey } from '@/features/kyc-features/actionSummary'
import {
    accountsGroupWord,
    MAIN_BANK_CURRENCIES,
    OTHER_BANK_CURRENCIES,
    TRANSFER_CURRENCIES,
} from '@/features/kyc-features/accountsGroup'
import {
    accountEntry,
    heldAccountWord,
    isBankPostalCodeStep,
    offeredStatusWord,
    routeWord,
    type StatusWord,
} from '@/features/kyc-features/report'
import { withheldStillOpens } from '@/features/deposit-accounts/hubRows'
import { isPausedCorridor, pausedCorridorWord } from '@/features/deposit-accounts/pausedCorridor'
import { DEFAULT_ACCOUNT_LIMIT, DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import type { DepositAccountView, DepositCorridor, UnavailableCorridor } from '@/features/deposit-accounts/types'
import type { CapabilityRoute, FeatureReport, FeatureReportEntry, NextAction } from '@/types/capabilities'
import { isNonUnifiedBridgeAction } from '@/utils/capability-gate'
import { waitIsLate } from './waitIsLate'

/** What the link beside a row does. */
export type AccountLink =
    /** today's claim screen (spec 9.3: no new consent path) */
    | 'set-up'
    /** claims are off for this user: no account can be claimed, so the bank hub's one-time transfer is the way in */
    | 'hub'
    /** the step the entry names: the proof of address, or another step */
    | 'step'
    | 'support'
    /** at the limit: the limit drawer, which offers support */
    | 'ask-support'
    /**
     * a held account that takes money: the row opens its bank details. Settings and the retired
     * /profile/accounts land on this drawer, so it is where people look for them (Release 171 review round 2)
     */
    | 'details'
    /** ops paused the rail, a held account's included: the row opens the paused drawer */
    | 'paused'

export interface AccountRow {
    corridor: DepositCorridor
    currency: string
    word: StatusWord
    link?: AccountLink
    /** the step is the proof of address (its own label and sentence) */
    addressStep?: boolean
    /** the step is the Bridge postal code correction (its own label and sentence) */
    postalStep?: boolean
    /** specific imperative label key for the step (`verification.actionSummary.*`) */
    actionSummary?: ActionSummaryKey | null
}

/**
 * The currencies whose account the provider holds for the user, in its own name; the accounts of every
 * other currency carry their owner's name. A fact about the provider's product (mono design/design.md,
 * the Accounts drawer, records how it was checked). The API states the name only once an account exists
 * (`matching.nameOnAccount`), so the "?" uses this list for an account not opened yet and the account's
 * own answer wherever the API gives one. Change it when the provider changes how it names a currency's
 * accounts.
 */
const PROVIDER_NAMED_CURRENCIES: readonly string[] = ['GBP']

export interface AccountHolders {
    user: string[]
    provider: string[]
}

export interface AccountsDrawerModel {
    word: StatusWord | null
    /**
     * "My bank accounts": every bank currency the user is offered (USD and EUR first, then GBP, MXN and
     * COP), held or not, a row each in every state. One list since 30 Nov: its "?" says that some
     * accounts are in the user's name and others are held for them.
     */
    mine: AccountRow[]
    /**
     * Whose name each account of the list carries, for the "?": the currencies in the user's name and those
     * the provider holds for them. Every account of the list is in one of the two (Aleks, 30 Nov 2026).
     */
    holders: AccountHolders
    /** a transfer that asks for a step (a new ID document, for one) links to it, as an account does */
    transfers: Pick<AccountRow, 'corridor' | 'currency' | 'word' | 'link' | 'addressStep' | 'actionSummary'>[]
    /**
     * "ARS · Pay a Mercado Pago QR", for a user outside Argentina: paying a merchant's QR needs no Argentine
     * residence, so everyone has it, above the Pix row. A resident's own ARS row already stands for pesos.
     */
    arsPay: StatusWord | null
    /** "Pix · Send to a Pix key", for a user outside Brazil */
    pixSend: StatusWord | null
    /** a row reads Not approved, or waits (Under review, Waitlist) with no bank account working: the drawer offers the other ways to add money */
    otherWays: boolean
    /** at least one bank account is already available to use */
    hasWorkingBank: boolean
    /**
     * A row has waited (Getting ready, Under review) for over a week: the drawer says so once and offers
     * support, as the one-account drawer does (`waitIsLate`)
     */
    lateWait: boolean
    /**
     * When no bank account works yet and every "Action needed" bank row points to the exact same step
     * (e.g. one Bridge proof-of-address or terms step), the drawer promotes that step to its primary CTA.
     */
    sharedStep?: AccountRow
    /** True when two or more bank rows share `sharedStep`, so the drawer explains one step unlocks them. */
    sharedStepMultiple?: boolean
}

export interface AccountsDrawerInput {
    report: FeatureReport
    accounts: Partial<Record<DepositCorridor, DepositAccountView | undefined>>
    /** the corridors the user holds (`virtualAccountRows(...).held`) */
    held: readonly DepositCorridor[]
    unavailable?: Partial<Record<DepositCorridor, UnavailableCorridor | undefined>>
    /** the standing-accounts rollout (`useDepositAccountsEnabled`): off means the claim step redirects away */
    claimsEnabled: boolean
    slotsHeld: number
    accountLimit?: number
    residenceIso2s: readonly string[]
    routes?: readonly CapabilityRoute[]
    nextActions?: readonly NextAction[]
    /** the identity check is not passed: nothing opens yet, so no row offers to */
    locked: boolean
    /** the clock a wait is late against; tests pin it */
    now?: number
}

const CORRIDOR_OF: Readonly<Record<string, DepositCorridor>> = Object.fromEntries(
    Object.values(DEPOSIT_RAILS).map((rail) => [rail.currency, rail.corridor])
)

/** The corridor a currency's account or transfer runs on. */
export function corridorOf(currency: string): DepositCorridor {
    return CORRIDOR_OF[currency]
}

function entryOf(report: FeatureReport, currency: string): FeatureReportEntry {
    const local = (TRANSFER_CURRENCIES as readonly string[]).includes(currency)
    return accountEntry(report, local ? 'local' : 'bank', currency)
}

/** The step's link where the word asks for one. */
function stepLink(
    word: StatusWord,
    entry: FeatureReportEntry,
    nextActions?: readonly NextAction[]
): Pick<AccountRow, 'link' | 'addressStep' | 'postalStep' | 'actionSummary'> {
    if (word === 'action_needed') {
        const actionSummary = actionSummaryKey(entry, nextActions)
        return {
            link: 'step',
            addressStep: entry.action === RESIDENCE_ADDRESS_ACTION_KEY,
            ...(isBankPostalCodeStep(entry) && { postalStep: true }),
            ...(actionSummary && { actionSummary }),
        }
    }
    // a closed account, like a refused one, reopens only through support
    if (word === 'not_approved' || word === 'closed') return { link: 'support' }
    return {}
}

function stepKeyOf(entry: FeatureReportEntry): string | null {
    if (isBankPostalCodeStep(entry)) return 'postal:invalid_bank_postal_code'
    if (entry.state === 'action_required' && isNonUnifiedBridgeAction(entry.action)) return entry.action ?? null
    if (entry.informationRequest?.state === 'open') return `info-request:${entry.informationRequest.id}`
    return entry.action ?? null
}

/**
 * The Accounts drawer (spec 5.1), from the two layers of spec 7.1: the accounts the user holds come
 * from the standing accounts; every pill of an account not held comes from its currency's entry.
 */
export function accountsDrawerModel(input: AccountsDrawerInput): AccountsDrawerModel {
    const { report, accounts, held, unavailable, claimsEnabled, slotsHeld, locked, nextActions } = input
    const limit = input.accountLimit ?? DEFAULT_ACCOUNT_LIMIT
    const full = slotsHeld >= limit

    // USD and EUR first, then the other currencies: the order every list here reads
    const order = [...MAIN_BANK_CURRENCIES, ...OTHER_BANK_CURRENCIES] as readonly string[]
    const byCurrency = (a: DepositCorridor, b: DepositCorridor) =>
        order.indexOf(DEPOSIT_RAILS[a].currency) - order.indexOf(DEPOSIT_RAILS[b].currency)
    const heldRows: AccountRow[] = [...held].sort(byCurrency).map((corridor) => {
        const { currency } = DEPOSIT_RAILS[corridor]
        const entry = entryOf(report, currency)
        const word = heldAccountWord(accounts[corridor]?.status ?? 'provisioning', entry)
        if (word === 'available') return { corridor, currency, word, link: 'details' as const }
        return { corridor, currency, word, ...stepLink(word, entry, nextActions) }
    })
    const heldCurrencies = new Set(heldRows.map((row) => row.currency))

    const unheld = (currency: string): AccountRow | null => {
        const corridor = corridorOf(currency)
        if (heldCurrencies.has(currency)) return null
        // A paused rail's accounts are not listed, so a holder's account is here too: it reads Paused, or
        // Waitlist while the Bridge waitlist holds the user (an account they hold is listed and keeps its word)
        if (isPausedCorridor(unavailable?.[corridor]))
            return { corridor, currency, word: pausedCorridorWord(unavailable?.[corridor]), link: 'paused' }
        // COP is not in the feature report: only the accounts list says its residence closes it. Every
        // other currency's refusal is the report's (the list labels each refusal a residence one)
        const inReport = currency in report.bank.accounts || currency in report.local.accounts
        if (!inReport && unavailable?.[corridor]?.cause === 'residence-restricted') return null
        const entry = entryOf(report, currency)
        const word = offeredStatusWord(entry)
        if (!word) return null
        // an approved currency keeps its word until the user sets up its account (correction of 27 Nov)
        if ((word === 'not_set_up' || word === 'available') && !locked) {
            // at the limit the row keeps its pill and asks support (ruling of 29 Nov)
            if (full) return { corridor, currency, word, link: 'ask-support' }
            // the accounts list can refuse a corridor the report still offers. The claim step would turn the user
            // away, so the row keeps its word and offers nothing (the bank hub's rule, `withheldStillOpens`)
            const withheld = unavailable?.[corridor]
            if (withheld && !withheldStillOpens(withheld)) return { corridor, currency, word }
            return { corridor, currency, word, link: claimsEnabled ? 'set-up' : 'hub' }
        }
        return { corridor, currency, word, ...stepLink(word, entry, nextActions) }
    }
    const shown = (rows: (AccountRow | null)[]) => rows.filter((row): row is AccountRow => row !== null)

    const rowOf = (currency: string) => heldRows.find((row) => row.currency === currency) ?? unheld(currency)
    const mine = shown(order.map(rowOf))

    const transfers = TRANSFER_CURRENCIES.flatMap((currency) => {
        const entry = entryOf(report, currency)
        const word = offeredStatusWord(entry)
        if (!word) return []
        return [
            {
                corridor: corridorOf(currency),
                currency,
                word,
                ...(word === 'action_needed' && stepLink(word, entry, nextActions)),
            },
        ]
    })
    const livesInBrazil = input.residenceIso2s.some((iso2) => iso2.toUpperCase() === 'BR')
    const pixRoute = input.routes?.find((route) => route.operation === 'withdraw' && route.method === 'PIX_BR')
    const pixSend = livesInBrazil ? null : routeWord(pixRoute)
    const livesInArgentina = input.residenceIso2s.some((iso2) => iso2.toUpperCase() === 'AR')
    const arsPay = livesInArgentina ? null : offeredStatusWord(report.qr)

    // the account's own answer first; the provider's usual naming where the API has none yet
    const nameOn = (row: AccountRow): 'user' | 'provider' => {
        const known = accounts[row.corridor]?.matching?.nameOnAccount
        if (known === 'user' || known === 'provider') return known
        return PROVIDER_NAMED_CURRENCIES.includes(row.currency) ? 'provider' : 'user'
    }
    const words = mine.map((row) => row.word)
    // the wait's `since` is the currency's entry, as the one-account drawer reads it
    const late = (row: Pick<AccountRow, 'currency' | 'word'>) =>
        (row.word === 'getting_ready' || row.word === 'under_review') &&
        waitIsLate(entryOf(report, row.currency).since, input.now)
    const allWords = [...words, ...transfers.map((row) => row.word)]
    const hasWorkingBank = words.includes('available')
    const actionMine = mine.filter((row) => row.word === 'action_needed')
    const sharedStepKeys =
        !locked && !hasWorkingBank && actionMine.length > 0 && actionMine.every((row) => row.link === 'step')
            ? new Set(actionMine.map((row) => stepKeyOf(entryOf(report, row.currency))))
            : null
    const sharedStep =
        sharedStepKeys && sharedStepKeys.size === 1 && !sharedStepKeys.has(null) ? actionMine[0] : undefined

    return {
        word: accountsGroupWord(report, Object.fromEntries(heldRows.map((row) => [row.currency, row.word]))),
        mine,
        holders: {
            user: mine.filter((row) => nameOn(row) === 'user').map((row) => row.currency),
            provider: mine.filter((row) => nameOn(row) === 'provider').map((row) => row.currency),
        },
        transfers,
        arsPay,
        pixSend,
        // a review has no set time: while no bank account works, the working route keeps the user able to add money
        otherWays:
            allWords.includes('not_approved') ||
            ((allWords.includes('under_review') || allWords.includes('waitlist')) && !words.includes('available')),
        hasWorkingBank,
        lateWait: [...mine, ...transfers].some(late),
        ...(sharedStep ? { sharedStep, sharedStepMultiple: actionMine.length > 1 } : {}),
    }
}
