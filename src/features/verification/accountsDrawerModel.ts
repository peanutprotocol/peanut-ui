import { accountHolder } from '@/features/deposit-accounts/accountHolder'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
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
    IDENTITY_ACTION,
    isBankPostalCodeStep,
    offeredStatusWord,
    routeWord,
    type StatusWord,
} from '@/features/kyc-features/report'
import { endKey } from '@/features/deposit-accounts/endKey'
import { withheldStillOpens } from '@/features/deposit-accounts/hubRows'
import { isPausedCorridor } from '@/features/deposit-accounts/pausedCorridor'
import { DEFAULT_ACCOUNT_LIMIT, DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import type {
    AccountPrice,
    DepositAccountView,
    DepositCorridor,
    ExtraAccountOffer,
    UnavailableCorridor,
} from '@/features/deposit-accounts/types'
import type { CapabilityRoute, FeatureReport, FeatureReportEntry, NextAction } from '@/types/capabilities'
import { isNonUnifiedBridgeAction } from '@/utils/capability-gate'
import { waitIsLate } from './waitIsLate'

/** What a row does: a link beside its pill, or a tap on the whole row (`ask-support`, `details`, `paused`). */
export type AccountLink =
    /** today's claim screen (spec 9.3: no new consent path) */
    | 'set-up'
    /** claims are off for this user: no account can be claimed, so the bank hub's one-time transfer is the way in */
    | 'hub'
    /** the step the entry names: the proof of address, or another step */
    | 'step'
    /** at the limit: the row opens the limit drawer, which offers support */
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
    /** the set-up replaces the user's one unused account */
    swap?: true
    /** the held account closes, or is paused, that day */
    closesAt?: string
    endKey?: ReturnType<typeof endKey>
    /** one more account costs money: the row names the price, and its tap goes on to it */
    price?: AccountPrice
    /** the account is paused, and the link switches it on again */
    switchOn?: true
    /** the step is the proof of address (its own label and sentence) */
    addressStep?: boolean
    /** the step is the Bridge postal code correction (its own label and sentence) */
    postalStep?: boolean
    /** specific imperative label key for the step (`verification.actionSummary.*`) */
    actionSummary?: ActionSummaryKey | null
}

export interface AccountHolders {
    user: string[]
    provider: string[]
}

/** Accounts that only support can move on, with one reason: refused, or closed. */
export interface SupportLine {
    kind: 'refused' | 'closed'
    /** the reason's own catalog line, where "Our provider did not approve this account." would not be true */
    reasonKey?: string
    currencies: string[]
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
    /** a row reads Not approved: the drawer offers the other ways to add money */
    otherWays: boolean
    /** at least one bank account is already available to use */
    hasWorkingBank: boolean
    /**
     * A row has waited (Getting ready, Under review) for over a week: the drawer says so once and offers
     * support, as the one-account drawer does (`waitIsLate`)
     */
    lateWait: boolean
    /**
     * Refused and closed bank accounts: the drawer says why under the list, and support is a button, never a
     * link on a row (TASK-26181). `about` names the accounts for the support agent, in English on purpose.
     */
    supportCase?: { lines: SupportLine[]; about: string }
    /**
     * When no bank account works yet and every "Action needed" bank row points to the exact same step
     * (e.g. one Bridge proof-of-address or terms step), the drawer promotes that step to its primary CTA.
     * Next to a refused or closed account the first step leads even when the rows ask for different ones.
     */
    sharedStep?: AccountRow
    /** True when two or more bank rows share `sharedStep`, so the drawer explains one step unlocks them. */
    sharedStepMultiple?: boolean
    /** `sharedStep` is only its own row's step: the other rows ask for another one and keep their links */
    otherSteps?: boolean
    /**
     * Accounts the user can still open, while a row offers Set up: the drawer states the limit before the tap,
     * because an opened account's currency cannot be changed. Counted as the backend's cap counts: a currency in
     * review holds no slot until the user opens its account.
     */
    slotsLeft?: number
    /** how many accounts the user may hold; with `offer`, how many of them are free */
    limit: number
    offer?: ExtraAccountOffer
}

export interface AccountsDrawerInput {
    report: FeatureReport
    accounts: Partial<Record<DepositCorridor, DepositAccountView | undefined>>
    /** the corridors the user holds (`virtualAccountRows(...).held`) */
    held: readonly DepositCorridor[]
    unavailable?: Partial<Record<DepositCorridor, UnavailableCorridor | undefined>>
    /** the standing-accounts rollout (`useDepositAccountsEnabled`): off means the claim step redirects away */
    claimsEnabled: boolean
    /** corridors the user's one unused account may be exchanged for, at the limit */
    swappable?: ReadonlySet<DepositCorridor>
    /** corridors that open for `offer`'s price, above the free accounts */
    extra?: ReadonlySet<DepositCorridor>
    /** corridors whose account is paused and can be switched on again */
    paused?: ReadonlySet<DepositCorridor>
    /** corridors whose account waits for the provider to reopen it: it holds its slot already, and a tap asks again */
    reopening?: ReadonlySet<DepositCorridor>
    offer?: ExtraAccountOffer
    slotsHeld: number
    /** the standing-accounts read failed: `slotsHeld` is then an empty default, not a count */
    readFailed: boolean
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
    return {}
}

/**
 * The row's pill. At the limit an account the user never opened gets none: it cannot be opened, whatever its
 * word, and "Available" there looks like an open account. The tap explains the limit (TASK-26313).
 */
export function rowPill({ word, link, price }: Pick<AccountRow, 'word' | 'link' | 'price'>): StatusWord | null {
    if (word === 'paused') return word
    return link === 'ask-support' || price ? null : word
}

/** Refusals the provider itself decided: the drawers' own sentence says so, shorter than the catalog's. */
const PROVIDER_REFUSALS: ReadonlySet<string> = new Set(['bridge_terminal_rejection', 'terminal_rejection'])
/**
 * Refusals whose catalog line says nothing the user can act on ("Verification issue"), or asks for a new ID
 * check the drawers cannot start: the drawers send these to support, their one way out.
 */
const SUPPORT_REFUSALS: ReadonlySet<string> = new Set(['verification_blocked', 'document_country_unsupported'])

/**
 * The line for a refusal that "Our provider did not approve this account." does not describe: a duplicate
 * account, a residence, the ID check, a step out of retries. Undefined keeps that sentence.
 */
export function refusalReasonKey(entry: FeatureReportEntry): string | undefined {
    if (entry.state !== 'refused' || PROVIDER_REFUSALS.has(entry.reason ?? '')) return undefined
    if (SUPPORT_REFUSALS.has(entry.reason ?? '')) return 'verification.drawers.refusedSupportBody'
    const key = reasonCodeKey(entry.reason)
    if (key) return `identity.${key}`
    return entry.action === IDENTITY_ACTION ? 'verification.drawers.afterIdRefused' : undefined
}

export type AccountsDrawerButton = 'support' | 'step' | 'route' | 'got-it'

/**
 * The drawer's buttons, two at most. A refused or closed account puts support first, unless a step can still
 * open another account; the working add-money route follows only while no bank account works.
 */
export function accountsDrawerButtons(
    model: Pick<AccountsDrawerModel, 'supportCase' | 'sharedStep' | 'otherWays' | 'hasWorkingBank'>,
    hasRoute: boolean
): { primary: AccountsDrawerButton; secondary?: AccountsDrawerButton } {
    const offersRoute = hasRoute && !model.hasWorkingBank
    if (model.supportCase) {
        if (model.sharedStep) return { primary: 'step', secondary: 'support' }
        return offersRoute ? { primary: 'support', secondary: 'route' } : { primary: 'support' }
    }
    if (model.otherWays && offersRoute) return { primary: 'route' }
    return { primary: model.sharedStep ? 'step' : 'got-it' }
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
        const { closing, paid } = accounts[corridor] ?? {}
        const closesAt = closing?.closesAt ?? (paid?.renewal && paid.until)
        if (word === 'available')
            return {
                corridor,
                currency,
                word,
                link: 'details' as const,
                ...(closesAt && { closesAt, endKey: endKey(closing ? closing.reason : 'unpaid') }),
            }
        return { corridor, currency, word, ...stepLink(word, entry, nextActions) }
    })
    const heldCurrencies = new Set(heldRows.map((row) => row.currency))

    const unheld = (currency: string): AccountRow | null => {
        const corridor = corridorOf(currency)
        if (heldCurrencies.has(currency)) return null
        // A paused rail's accounts are not listed, so a holder's account is here too: it reads Paused
        if (isPausedCorridor(unavailable?.[corridor])) return { corridor, currency, word: 'paused', link: 'paused' }
        // COP is not in the feature report: only the accounts list says its residence closes it. Every
        // other currency's refusal is the report's (the list labels each refusal a residence one)
        const inReport = currency in report.bank.accounts || currency in report.local.accounts
        if (!inReport && unavailable?.[corridor]?.cause === 'residence-restricted') return null
        const entry = entryOf(report, currency)
        const word = offeredStatusWord(entry)
        if (!word) return null
        const price = input.extra?.has(corridor) ? input.offer : undefined
        const atLimit = full && !input.reopening?.has(corridor)
        if (claimsEnabled && input.paused?.has(corridor))
            return {
                corridor,
                currency,
                word: 'paused',
                ...(atLimit && !price ? { link: 'ask-support' } : { link: 'set-up', switchOn: true, price }),
            }
        // an approved currency keeps its word until the user sets up its account (correction of 27 Nov)
        const unopened = word === 'not_set_up' || word === 'available'
        const swaps = claimsEnabled && !locked && !!input.swappable?.has(corridor)
        // at the limit the row opens the limit drawer, whatever the ID check says (ruling of 29 Nov, TASK-26181),
        // unless a swap is offered; its pill is `rowPill`'s
        if (unopened && claimsEnabled && !locked && price && !swaps)
            return { corridor, currency, word, link: 'set-up', price }
        if (unopened && atLimit && !swaps) return { corridor, currency, word, link: 'ask-support' }
        if (unopened && !locked) {
            // the accounts list can refuse a corridor the report still offers. The claim step would turn the user
            // away, so the row keeps its word and offers nothing (the bank hub's rule, `withheldStillOpens`)
            const withheld = unavailable?.[corridor]
            if (withheld && !withheldStillOpens(withheld)) return { corridor, currency, word }
            return {
                corridor,
                currency,
                word,
                link: claimsEnabled ? 'set-up' : 'hub',
                ...(atLimit && { swap: true as const }),
            }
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

    const nameOn = (row: AccountRow) => accountHolder(row.currency, accounts[row.corridor]?.matching?.nameOnAccount)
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
    const isShared = !!sharedStepKeys && sharedStepKeys.size === 1 && !sharedStepKeys.has(null)

    const supportLines: SupportLine[] = []
    for (const row of mine) {
        if (row.word !== 'not_approved' && row.word !== 'closed') continue
        const kind = row.word === 'closed' ? 'closed' : 'refused'
        const reasonKey = kind === 'refused' ? refusalReasonKey(entryOf(report, row.currency)) : undefined
        const line = supportLines.find((other) => other.kind === kind && other.reasonKey === reasonKey)
        if (line) line.currencies.push(row.currency)
        else supportLines.push({ kind, currencies: [row.currency], ...(reasonKey && { reasonKey }) })
    }
    const supportAbout = [...mine, ...transfers].flatMap((row) => {
        if (row.word === 'closed') return [`${row.currency} account closed`]
        if (row.word === 'not_approved') return [`${row.currency} account not approved`]
        // the button replaces the late wait's own support link
        return late(row) ? [`${row.currency} account waiting for over a week`] : []
    })
    // a step that can still open another account goes before support; a row that only offers Set up does not
    const sharedStep = isShared || (sharedStepKeys && supportLines.length > 0) ? actionMine[0] : undefined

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
            allWords.includes('not_approved') || (allWords.includes('under_review') && !words.includes('available')),
        hasWorkingBank,
        lateWait: [...mine, ...transfers].some(late),
        ...(supportLines.length > 0 && { supportCase: { lines: supportLines, about: supportAbout.join(', ') } }),
        ...(sharedStep && {
            sharedStep,
            sharedStepMultiple: isShared && actionMine.length > 1,
            ...(!isShared && { otherSteps: true }),
        }),
        limit,
        offer: input.offer,
        // with a limit of one the currency can change once (the free swap), so the notice does not hold
        ...(!input.readFailed && !full && limit > 1 && mine.some((row) => row.link === 'set-up')
            ? { slotsLeft: limit - slotsHeld }
            : {}),
    }
}
