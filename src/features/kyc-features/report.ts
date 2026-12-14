import type { DepositAccountStatus } from '@/features/deposit-accounts/types'
import type { InformationRequestState } from '@/services/information-requests.types'
import type {
    CapabilityRoute,
    FeatureReport,
    FeatureReportEntry,
    NextAction,
    RailCapability,
    RailChannel,
    RailOperation,
} from '@/types/capabilities'

/**
 * Reading the API's feature report (`capabilities.features`, api
 * `kyc/feature-report.ts`). The API decides what the user can do with each
 * feature and each bank account; every screen renders that answer through the
 * mappers here and decides nothing of its own (review item B5).
 */

/** `action` values that are not `nextActions` keys. */
export const VERIFY_ACTION = 'verify'
export const ACTIVATE_ACTION = 'activate'
/** On a refusal: the identity check made it, and the identity's own screen explains it. */
export const IDENTITY_ACTION = 'identity'

export type KycFeature = keyof FeatureReport

/** Manteca closed this country's account; only support can reopen it. */
export const MANTECA_ACCOUNT_REJECTED_REASON = 'manteca_account_rejected'

/**
 * The local feature refused because another entry serves the residence: a resident of Brazil gets
 * Pix from its route, not a Manteca account. Nothing is closed; the Pix screens read the route.
 */
export const LOCAL_SERVED_ELSEWHERE_REASON = 'local_served_elsewhere'

/**
 * A local refusal that is the residence's answer, not a closed account: no account for this
 * residence (`local_residence_unsupported`), or another entry serves it.
 */
export function isLocalResidenceRefusal(reason: string | undefined): boolean {
    return reason === 'local_residence_unsupported' || reason === LOCAL_SERVED_ELSEWHERE_REASON
}

/** A report the API has not sent: nothing is offered and nothing is refused until it arrives. */
const UNKNOWN: FeatureReportEntry = { state: 'pending' }
export const UNKNOWN_REPORT: FeatureReport = {
    qr: UNKNOWN,
    local: { ...UNKNOWN, accounts: {} },
    bank: { ...UNKNOWN, accounts: {} },
    card: UNKNOWN,
}

/**
 * The entry for a scope that names no account the report knows (a country or
 * currency with no rail). It asks for identity first; a gate that knows the
 * identity is verified reads it as an enrollment instead ({@link isUnmappedEntry}).
 */
const UNMAPPED: FeatureReportEntry = Object.freeze({ state: 'action_required', action: VERIFY_ACTION })
export const isUnmappedEntry = (entry: FeatureReportEntry): boolean => entry === UNMAPPED

/** The account a bank method opens. A catalog fact: which currency a rail carries. */
const METHOD_ACCOUNTS: Readonly<Record<string, { feature: 'bank' | 'local'; currency: string }>> = {
    ACH_US: { feature: 'bank', currency: 'USD' },
    SEPA_EU: { feature: 'bank', currency: 'EUR' },
    FASTER_PAYMENTS_GB: { feature: 'bank', currency: 'GBP' },
    SPEI_MX: { feature: 'bank', currency: 'MXN' },
    PIX_BR: { feature: 'local', currency: 'BRL' },
    BANK_TRANSFER_AR: { feature: 'local', currency: 'ARS' },
}

/** The account a bank country opens, as the rails name their jurisdiction. */
const COUNTRY_ACCOUNTS: Readonly<Record<string, { feature: 'bank' | 'local'; currency: string }>> = {
    US: METHOD_ACCOUNTS.ACH_US,
    EU: METHOD_ACCOUNTS.SEPA_EU,
    GB: METHOD_ACCOUNTS.FASTER_PAYMENTS_GB,
    MX: METHOD_ACCOUNTS.SPEI_MX,
    BR: METHOD_ACCOUNTS.PIX_BR,
    AR: METHOD_ACCOUNTS.BANK_TRANSFER_AR,
}

export interface ReportScope {
    channel?: RailChannel
    country?: string
    method?: string
    railId?: string
}

/** Unmapped currencies cannot inherit access from the overall feature. */
export function accountEntry(report: FeatureReport, feature: 'bank' | 'local', currency: string): FeatureReportEntry {
    const known = Object.values(METHOD_ACCOUNTS).some(
        (account) => account.feature === feature && account.currency === currency
    )
    return report[feature]?.accounts?.[currency] ?? (known && report[feature] ? report[feature] : UNMAPPED)
}

/**
 * The entry a gate scope reads: the account a method, rail or country opens,
 * else the feature the operation is. Paying is QR (Manteca) or the card;
 * adding and withdrawing money are the bank accounts.
 */
export function reportEntry(
    report: FeatureReport,
    op: RailOperation,
    scope: ReportScope = {},
    rails: readonly RailCapability[] = []
): FeatureReportEntry {
    const rail = scope.railId ? rails.find((candidate) => candidate.id === scope.railId) : undefined
    const [providerOfId, methodOfId] = scope.railId?.split('.') ?? []
    const provider = rail?.provider ?? providerOfId
    const method = (scope.method ?? rail?.method ?? methodOfId)?.toUpperCase()
    if (provider === 'rain' || scope.channel === 'card') return report.card
    if (scope.channel === 'qr-only' || (op === 'pay' && provider === 'manteca')) return report.qr

    const country = scope.country?.toUpperCase()
    // A bank country outside the fixed six (Colombia) reads the account its own rail carries.
    const countryRail = country
        ? rails.find((candidate) => candidate.channel === 'bank' && candidate.country === country)
        : undefined
    const railAccount = rail ?? countryRail
    const account =
        (method ? METHOD_ACCOUNTS[method] : undefined) ??
        (railAccount
            ? {
                  // Brazil's Pix account is the local one on either provider
                  feature: railAccount.provider === 'manteca' || railAccount.provider === 'avenia' ? 'local' : 'bank',
                  currency: railAccount.currency,
              }
            : undefined) ??
        (country ? COUNTRY_ACCOUNTS[country] : undefined)
    if (account) return accountEntry(report, account.feature as 'bank' | 'local', account.currency)
    if (scope.railId || scope.method || scope.country) return UNMAPPED
    if (provider === 'manteca') return report.local
    if (provider === 'bridge') return report.bank
    if (op === 'pay' && !scope.channel) return report.qr
    // Any bank account: the bank feature, unless only the local one moves money.
    return report.bank.state !== 'on' && report.local.state === 'on' ? report.local : report.bank
}

/** The descriptor behind an entry's action, when it is a `nextActions` key. */
export function entryAction(
    entry: FeatureReportEntry,
    nextActions: readonly NextAction[] = []
): NextAction | undefined {
    return entry.action ? (nextActions ?? []).find((action) => action.key === entry.action) : undefined
}

/** The entry when it is refused and only support can lift it (a provider's final rejection); else undefined. */
export function supportRefusal(
    entry: FeatureReportEntry | undefined,
    nextActions: readonly NextAction[]
): FeatureReportEntry | undefined {
    return entry?.state === 'refused' && entryAction(entry, nextActions)?.kind === 'contact-support' ? entry : undefined
}

/** Why an entry is refused; undefined while it is not. */
export function refusalOf(entry: FeatureReportEntry | undefined): string | undefined {
    return entry?.state === 'refused' ? entry.reason : undefined
}

/** Manteca closed this account: deposits and withdrawals there stop until support reopens it. */
export function isMantecaAccountClosed(entry: FeatureReportEntry | undefined): boolean {
    return refusalOf(entry) === MANTECA_ACCOUNT_REJECTED_REASON
}

/**
 * Whether the screens show an entry. False when where the user lives closes it (`offered`, api#2301).
 * An older API sends no `offered`: a local account refused for the residence is the one case the
 * app can tell from the reason alone.
 */
export function isOffered(entry: FeatureReportEntry): boolean {
    return entry.offered ?? !(entry.state === 'refused' && isLocalResidenceRefusal(entry.reason))
}

/** Bridge could not use the postal code of the verified address (api resolver, `INVALID_BRIDGE_POSTAL_CODE`). */
const BANK_POSTAL_CODE_REASON = 'invalid_bank_postal_code'

/**
 * A bank account Bridge refused over the postal code of the verified address. The user corrects the
 * code without support (`BridgePostalCorrectionModal`, reached through the account's deposit gate), so
 * the account is a step to take, not a refusal. Only Bridge sends this reason; an entry that names
 * another provider is not this step. An older API names no provider: the bank accounts are Bridge's.
 */
export function isBankPostalCodeStep(entry: FeatureReportEntry | undefined): boolean {
    return (
        entry?.state === 'refused' &&
        entry.reason === BANK_POSTAL_CODE_REASON &&
        (entry.provider ?? 'bridge') === 'bridge'
    )
}

/** The Bridge waitlist holds the user (api `bridge/waitlist.ts`): no new bank account until we release them. */
export const BANK_WAITLIST_REASON = 'bank_waitlist'

/**
 * A bank refusal that is the waitlist: a cost throttle, not a decision about the user. Nothing failed, the
 * user has no step to take and support cannot lift it, so it reads Waitlist, never Not approved, and offers
 * no support. Takes any reason string: the activation answer's generated union may predate the code.
 */
export function isBankWaitlist(reason: string | undefined): boolean {
    return reason === BANK_WAITLIST_REASON
}

/** A `setting_up` entry a provider or the address review is reviewing. Absent on an older API: not in review. */
export function isInReview(entry: FeatureReportEntry): boolean {
    return entry.state === 'setting_up' && entry.inReview === true
}

/**
 * The one vocabulary of a method or an account (TASK-25133, design.md "status words"), as pills.
 * Every screen that says where a feature or an account stands maps it through {@link statusWord}.
 */
export const STATUS_WORDS = [
    'available',
    'getting_ready',
    'under_review',
    'action_needed',
    'not_approved',
    'not_set_up',
    'not_available',
    'closed',
    'paused',
    'waitlist',
] as const
export type StatusWord = (typeof STATUS_WORDS)[number]

/**
 * The word for an API feature entry, or null when the app has no answer (no entry, `pending`, a
 * state a newer API added). An entry not offered where the user lives reads Not available
 * ({@link isOffered}); Verification and its drawers leave that row out, and a list that keeps every
 * account or method shows it. An entry the identity check holds (`action: 'verify'`) is not set up
 * yet: the "after the ID check" drawer says why, so it never reads "Action needed". A refusal the user
 * repairs alone, the Bridge postal code ({@link isBankPostalCodeStep}), reads "Action needed": its
 * link names the step ("Correct postal code"), as every other step's does. A provider's request for more
 * information on an account the user asked for (`informationRequest`) gives the word of the request.
 * The Bridge waitlist ({@link isBankWaitlist}) reads Waitlist: a refusal in the API's terms, but nobody said no.
 */
export function statusWord(entry: FeatureReportEntry | undefined): StatusWord | null {
    const word = entryWord(entry)
    const request = entry?.informationRequest
    if (!request || !word || !HELD_BY_REQUEST.has(word)) return word
    // Do not let a preparing or in_review information request hide the user's own pending action step.
    if (word === 'action_needed' && request.state !== 'open') return word
    return requestWord(request.state)
}

/**
 * The words a provider's request for more information replaces: an account the user asked for that does
 * not work yet. An account that works, is closed, is not offered or was never asked for keeps its word.
 */
const HELD_BY_REQUEST: ReadonlySet<StatusWord> = new Set([
    'getting_ready',
    'under_review',
    'action_needed',
    'not_approved',
])

/** A request the user can answer asks for a step; one still being prepared, or answered, is a review. */
function requestWord(state: InformationRequestState): StatusWord {
    return state === 'open' ? 'action_needed' : 'under_review'
}

function entryWord(entry: FeatureReportEntry | undefined): StatusWord | null {
    if (!entry) return null
    if (!isOffered(entry)) return 'not_available'
    switch (entry.state) {
        case 'on':
            return 'available'
        case 'setting_up':
            return isInReview(entry) ? 'under_review' : 'getting_ready'
        case 'action_required':
            return entry.action === VERIFY_ACTION ? 'not_set_up' : 'action_needed'
        case 'refused':
            if (isBankWaitlist(entry.reason)) return 'waitlist'
            return isBankPostalCodeStep(entry) ? 'action_needed' : 'not_approved'
        case 'ready':
            return 'not_set_up'
        default:
            // `pending` is "no answer yet"; a state a newer API added gets no word rather than a guess
            return null
    }
}

/**
 * The word on Verification, its drawers, Home and the Add money picker, which leave out a row not
 * offered where the user lives: {@link statusWord}, with Not available read as no row (null).
 */
export function offeredStatusWord(entry: FeatureReportEntry | undefined): StatusWord | null {
    const word = statusWord(entry)
    return word === 'not_available' ? null : word
}

/**
 * A standing account the user holds (`GET /users/deposit-accounts`, spec 7.1 layer 2): its own status
 * decides. While it is opened, the currency's entry adds what the provider asks.
 */
export function heldAccountWord(status: DepositAccountStatus, entry: FeatureReportEntry | undefined): StatusWord {
    switch (status) {
        case 'active':
        case 'retiring':
            return 'available'
        case 'revoked':
            return 'closed'
        case 'unavailable':
            return 'not_available'
        default: {
            const word = statusWord(entry)
            return word === 'action_needed' || word === 'under_review' || word === 'not_approved'
                ? word
                : 'getting_ready'
        }
    }
}

/**
 * One account's word: an account the user holds by its own status ({@link heldAccountWord}), any other by
 * the report's entry. The account drawer and the account's Activity row both read it, so a row never
 * shows a state its drawer does not (TASK-25133).
 */
export function accountWord(
    heldStatus: DepositAccountStatus | undefined,
    entry: FeatureReportEntry | undefined
): StatusWord | null {
    return heldStatus === undefined || heldStatus === 'unclaimed'
        ? offeredStatusWord(entry)
        : heldAccountWord(heldStatus, entry)
}

/** A route's state read as a feature entry, so a route (the Pix key send) takes the same words. */
const ROUTE_ENTRY_STATES: Record<Exclude<CapabilityRoute['state'], 'paused'>, FeatureReportEntry['state']> = {
    ready: 'on',
    action_required: 'action_required',
    pending: 'setting_up',
    refused: 'refused',
}

export function routeWord(route: Pick<CapabilityRoute, 'state' | 'action'> | undefined): StatusWord | null {
    if (!route) return null
    if (route.state === 'paused') return 'paused'
    return statusWord({ state: ROUTE_ENTRY_STATES[route.state], action: route.action })
}

/** A refusal only a person can lift (`duplicate_account`, `imported_identity_rejected`). */
const SUPPORT_CASE_REASONS: ReadonlySet<string> = new Set(['duplicate_account', 'imported_identity_rejected'])

export type EntryChip = 'active' | 'processing' | 'attention' | 'unlock' | 'notAvailable'

/**
 * What a tap on a bank row does, read from its entry's {@link statusWord}; the row's pill is the word
 * itself. Attention is a step the user takes, or a refusal they can do something about (a new identity
 * check, a message to support); a refusal with no way out closes the row like one not offered. A
 * report not read yet (`pending`) waits, as a row in progress does.
 */
export function entryChip(entry: FeatureReportEntry): EntryChip {
    if (entry.state === 'pending' && isOffered(entry)) return 'processing'
    switch (statusWord(entry)) {
        case 'available':
            return 'active'
        case 'getting_ready':
        case 'under_review':
            return 'processing'
        case 'action_needed':
            return 'attention'
        case 'not_set_up':
            return 'unlock'
        case 'not_approved':
            return entry.action || SUPPORT_CASE_REASONS.has(entry.reason ?? '') ? 'attention' : 'notAvailable'
        default:
            return 'notAvailable'
    }
}
