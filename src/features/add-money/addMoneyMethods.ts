import { createSerializer, parseAsString, parseAsStringLiteral } from 'nuqs/server'
import { corridorHasTopUp } from './countryRoutes'
import { ARS_ADD_MONEY_PATH, DEPOSIT_RAIL_ORDER, DEPOSIT_RAILS, isClaimable } from '@/features/deposit-accounts/rails'
import type { DepositCorridor } from '@/features/deposit-accounts/types'
import { residenceAllows } from '@/features/deposit-accounts/residenceGate'
import { askedBankAccounts, groupWord } from '@/features/kyc-features/accountsGroup'
import {
    actionSummaryKey,
    firstActionNeededBankEntry,
    type ActionSummaryKey,
} from '@/features/kyc-features/actionSummary'
import { accountEntry, offeredStatusWord, type StatusWord } from '@/features/kyc-features/report'
import type { FeatureReport, NextAction } from '@/types/capabilities'
import { PIX_ADD_MONEY_PATH } from '@/features/pix/pix.routes'
import { rewriteMethodPath } from '@/utils/native-routes'
import { withReturnTo } from '@/utils/return-to.utils'

/** The rows of the Add picker, Home's Add drawer and the card's funding step. */
export type AddMoneyPickerMethod = 'ars' | 'pix' | 'bank' | 'crypto'

const serializeBankHub = createSerializer({
    method: parseAsStringLiteral(['bank'] as const),
    step: parseAsStringLiteral(['details'] as const),
    corridor: parseAsString,
})

/** the bank hub: its country list routes to the reusable account or the one-time transfer (`useDepositCountryRouting`) */
export const BANK_HUB_PATH = serializeBankHub('/add-money', { method: 'bank' })

/** the bank details screen of an already-opened standing bank account */
export const bankAccountDetailsHref = (corridor: DepositCorridor): string =>
    serializeBankHub('/add-money', { method: 'bank', step: 'details', corridor })

/**
 * Where a row goes. `returnTo` is where its flow comes back to. The bank hub shares /add-money's path, so it
 * cannot return to the picker: it takes `bankReturnTo`, where the picker itself would return (none: Home).
 */
export function addMoneyMethodHref(
    method: AddMoneyPickerMethod,
    returnTo: string,
    bankReturnTo: string | null
): string {
    if (method === 'bank') return bankReturnTo ? withReturnTo(BANK_HUB_PATH, bankReturnTo) : BANK_HUB_PATH
    // Pix and ARS have one currency each, so they open the deposit, not a chooser of one row
    const path =
        method === 'crypto'
            ? '/add-money/crypto'
            : method === 'pix'
              ? PIX_ADD_MONEY_PATH
              : rewriteMethodPath(ARS_ADD_MONEY_PATH)
    return withReturnTo(path, returnTo)
}

/**
 * Where the Pix row stands on both Add lists, Home's drawer and the Add picker, read from the API's Pix
 * deposit route, never from a list of countries (the owner, 15 Nov):
 * - `first`: the route offers Pix on Avenia (`pixDepositOffered`): Pix leads (ruling of 12 Nov).
 * - `after-bank`: a Pix top-up already ready (a Manteca account set up before), or a resident of Brazil
 *   whose route is open and not paused, who can start Pix from the row.
 * - null: everyone else, among them a user who lives outside Brazil, a refused route, the Brazil pause
 *   and a user with no residence on file.
 */
function pixRowPlace(input: {
    pixDepositOffered?: boolean
    pixDepositRouteOpen?: boolean
    residenceIso2s: readonly string[]
    pixReady: boolean
}): 'first' | 'after-bank' | null {
    if (input.pixDepositOffered) return 'first'
    if (input.pixReady) return 'after-bank'
    if (input.residenceIso2s.includes('BR') && input.pixDepositRouteOpen) return 'after-bank'
    return null
}

/**
 * Whether both Add lists lead with the ARS row (the owner, 24 Nov), as Pix leads on Avenia. The API
 * sends no route for the peso top-up, so its own gate decides: a ready top-up, or a resident of
 * Argentina whose gate the provider has not refused. A step still open (verification, set-up, review)
 * keeps the row, because the flow takes the user through it. A Manteca outage keeps it too: the page
 * shows the outage. Nobody outside Argentina gets the row.
 */
export function arsRowShown(input: {
    arsTopUpOpen?: boolean
    residenceIso2s: readonly string[]
    arsReady: boolean
}): boolean {
    if (input.arsReady) return true
    return !!input.arsTopUpOpen && residenceAllows('BANK_TRANSFER_AR', [...input.residenceIso2s])
}

export function resolveAddMoneyMethods(input: {
    cryptoReady: boolean
    standingEnabled: boolean
    brazilPaused: boolean
    residenceIso2s: readonly string[]
    activeAccounts: readonly string[]
    readyTopUps: readonly string[]
    firstPaymentAt?: string | null
    /** The Pix deposit route is Avenia's, not refused and not under the Brazil pause (`pixDepositOffered`). */
    pixDepositOffered?: boolean
    /** The Pix deposit route is sent, and neither refused nor paused. */
    pixDepositRouteOpen?: boolean
    /** The peso top-up's gate has loaded and is not refused (`topUpGates.BANK_TRANSFER_AR`). */
    arsTopUpOpen?: boolean
    /** The provider refused or failed the ARS rail for an AR resident (keeps the row visible as Not approved). */
    arsProviderRefused?: boolean
    /** The provider refused or failed the Pix rail for a BR resident (keeps the row visible as Not approved). */
    pixProviderRefused?: boolean
}) {
    const ready = {
        account: [] as string[],
        transfer: [] as string[],
        pix: [] as string[],
        ars: [] as string[],
    }
    for (const corridor of DEPOSIT_RAIL_ORDER) {
        const rail = DEPOSIT_RAILS[corridor]
        if (isClaimable(rail) && input.activeAccounts.includes(rail.currency)) ready.account.push(rail.currency)
        if (!input.readyTopUps.includes(rail.currency) || !corridorHasTopUp(corridor)) continue
        if (!residenceAllows(corridor, [...input.residenceIso2s])) continue
        if (corridor === 'PIX_BR') {
            if (!input.brazilPaused) ready.pix.push(rail.currency)
        } else if (corridor === 'BANK_TRANSFER_AR') ready.ars.push(rail.currency)
        else ready.transfer.push(rail.currency)
    }
    // An offered Avenia route is also offered to a user who has not verified yet, so it never makes them
    // returning; nor does an open peso gate.
    const returning =
        !!input.firstPaymentAt ||
        !!(ready.account.length || ready.transfer.length || ready.pix.length || ready.ars.length)
    if (input.pixDepositOffered && !input.brazilPaused && !ready.pix.includes('BRL')) ready.pix.push('BRL')
    const pixRow = pixRowPlace({ ...input, pixReady: ready.pix.length > 0 })
    const arsRow = arsRowShown({ ...input, arsReady: ready.ars.length > 0 })
    // Bank accounts count wherever the user can hold or open one (the owner, 15 Nov). A row alone never
    // moves a user to the drawer, which still needs something ready or a payment. A ready one-time transfer
    // makes the user returning but is no usable method on its own: it sits behind the bank row.
    const accountsOffered = input.standingEnabled || ready.account.length > 0
    const usable = arsRow || pixRow !== null || accountsOffered || input.cryptoReady
    const pickerMethods: AddMoneyPickerMethod[] = []
    if (arsRow) pickerMethods.push('ars')
    if (pixRow === 'first') pickerMethods.push('pix')
    // One bank row for everybody (the owner, 25 Nov, Release 170.2): it opens the bank hub, where a
    // country leads to the reusable account when the user holds or can open one, else to the one-time
    // transfer (`useDepositCountryRouting`). The user never chooses between the two by name.
    pickerMethods.push('bank')
    if (pixRow === 'after-bank') pickerMethods.push('pix')
    pickerMethods.push('crypto')
    // The Brazil pause keeps the row a resident or a past Pix depositor had, as Paused, and the Pix page says
    // why (blind QA, release 171: a row that vanished read as a bug, while a paused COP showed). The row is no
    // usable method, so it moves nobody to the drawer and stays out of pickerMethods.
    const pixPaused =
        pixRow === null &&
        input.brazilPaused &&
        (input.residenceIso2s.includes('BR') || input.readyTopUps.includes('BRL'))
    // A provider failure/refusal keeps the local row visible as Not approved (opening AccountDrawer with a
    // working route + support), while staying out of pickerMethods so it never counts as usable or returning.
    const arsRefused =
        !arsRow && !!input.arsProviderRefused && residenceAllows('BANK_TRANSFER_AR', [...input.residenceIso2s])
    const pixRefused =
        pixRow === null && !pixPaused && !!input.pixProviderRefused && input.residenceIso2s.includes('BR')
    return {
        // the Home drawer lists the same rows as the picker (Kush, 27 Nov); `entry` only says which one opens
        entry: usable && returning ? ('drawer' as const) : ('picker' as const),
        ready,
        pickerMethods,
        pixPaused,
        arsRefused,
        pixRefused,
    }
}

/**
 * The rows shown on the Add money lists (`/verified`, `/add-money`, Home's Add drawer): usable
 * `pickerMethods` plus any local method kept visible in a non-usable state (`arsRefused`, `pixRefused`,
 * `pixPaused`) so a provider failure or pause never makes the row vanish silently.
 */
export function displayedAddMoneyMethods(input: {
    pickerMethods: readonly AddMoneyPickerMethod[]
    arsRefused?: boolean
    pixRefused?: boolean
    pixPaused?: boolean
    /** the page after the ID check, with every bank account refused: a route that works comes first (TASK-26181) */
    bankLast?: boolean
}): AddMoneyPickerMethod[] {
    let methods: AddMoneyPickerMethod[] = [...input.pickerMethods]
    if (input.arsRefused && !methods.includes('ars')) {
        methods = ['ars', ...methods]
    }
    if (input.pixRefused && !input.pixPaused && !methods.includes('pix')) {
        methods = methods.flatMap((key) => (key === 'bank' ? (['pix', 'bank'] as const) : [key]))
    } else if (input.pixPaused && !methods.includes('pix')) {
        methods = methods.flatMap((key) => (key === 'bank' ? (['bank', 'pix'] as const) : [key]))
    }
    if (!input.bankLast) return methods
    // a refused or paused local row is no way to add money either: it goes after the ones that work
    const works = input.pickerMethods.filter((key) => key !== 'bank')
    return [...works, ...methods.filter((key) => key !== 'bank' && !works.includes(key)), 'bank']
}

/**
 * The bank row of the Add lists (TASK-25133, spec 6.5), read from the word of the bank accounts the
 * user asked for (`askedBankAccounts`):
 * - `before-id-check`: nothing asked and the ID check not done; the row opens the drawer that says why.
 * - `not-asked`: verified, nothing asked; the row opens the bank hub, which leads with the residence's own account.
 * - `works`: one account is Available; the row is today's bank transfer.
 * - `status`: the asked accounts wait or need something; the row shows the word as a pill.
 * - `unknown`: no report, or no bank account is offered here; the row is today's bank transfer.
 */
export type BankRowState =
    | { kind: 'before-id-check' | 'not-asked' | 'works' | 'unknown' }
    | {
          kind: 'status'
          word: Exclude<StatusWord, 'available' | 'not_set_up'>
          /** one-line summary of what is needed when `word === 'action_needed'` */
          actionSummary?: ActionSummaryKey | null
          /** currency of the first bank account asking for an action (for one-tap ToS country scoping) */
          actionCurrency?: string
          /** exact NextAction key of the first bank account asking for an action (scopes Bridge ToS confirmation) */
          actionKey?: string
      }

/** A local transfer row (ARS, Pix): its word, and whether it opens only after the ID check. */
export interface LocalRowState {
    word: StatusWord | null
    beforeIdCheck: boolean
}

export interface AddMoneyRowStates {
    bank: BankRowState
    ars: LocalRowState
    pix: LocalRowState
}

/**
 * Where each row of the Add lists stands, in the six words of the verification screens. The words
 * come from `offeredStatusWord`; `held` is the word of each standing account the user holds, by currency
 * (`heldAccountWord`).
 */
export function addMoneyRowStates(input: {
    report: FeatureReport | undefined
    held: Readonly<Partial<Record<string, StatusWord>>>
    identityVerified: boolean
    nextActions?: readonly NextAction[]
}): AddMoneyRowStates {
    const { report, held, identityVerified, nextActions = [] } = input
    const opensAfterIdCheck = (word: StatusWord | null) => !identityVerified && (word === null || word === 'not_set_up')
    const local = (currency: 'ARS' | 'BRL'): LocalRowState => {
        const entry = report ? accountEntry(report, 'local', currency) : undefined
        const word = held[currency] ?? (entry ? offeredStatusWord(entry) : null)
        return {
            word,
            beforeIdCheck: opensAfterIdCheck(word),
        }
    }
    return {
        bank: bankRowState(report, held, opensAfterIdCheck, nextActions),
        ars: local('ARS'),
        pix: local('BRL'),
    }
}

function bankRowState(
    report: FeatureReport | undefined,
    held: Readonly<Partial<Record<string, StatusWord>>>,
    opensAfterIdCheck: (word: StatusWord | null) => boolean,
    nextActions: readonly NextAction[]
): BankRowState {
    if (!report) return { kind: 'unknown' }
    const asked = askedBankAccounts(report, held)
    const word = groupWord(asked.map((account) => account.word))
    if (opensAfterIdCheck(word)) return { kind: 'before-id-check' }
    switch (word) {
        case null:
            return { kind: 'unknown' }
        case 'not_set_up':
            return { kind: 'not-asked' }
        case 'available':
            return { kind: 'works' }
        case 'action_needed': {
            const first = firstActionNeededBankEntry(report, held)
            return {
                kind: 'status',
                word,
                actionSummary: actionSummaryKey(first?.entry, nextActions),
                ...(first ? { actionCurrency: first.currency } : {}),
                ...(first?.entry.action ? { actionKey: first.entry.action } : {}),
            }
        }
        default:
            return { kind: 'status', word }
    }
}

/** Whether a status word represents a blocked/waiting rail that cannot be used right now. */
export function isBlockedOrReviewWord(word: StatusWord | null | undefined): boolean {
    return word === 'under_review' || word === 'not_approved'
}
