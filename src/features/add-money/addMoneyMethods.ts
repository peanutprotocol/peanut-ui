import { corridorHasTopUp } from './countryRoutes'
import { DEPOSIT_RAIL_ORDER, DEPOSIT_RAILS, isClaimable } from '@/features/deposit-accounts/rails'
import { residenceAllows } from '@/features/deposit-accounts/residenceGate'
import { askedBankAccounts, groupWord } from '@/features/kyc-features/accountsGroup'
import { accountEntry, statusWord, type StatusWord } from '@/features/kyc-features/report'
import type { FeatureReport } from '@/types/capabilities'

export type AddMoneyMethod = 'account' | 'bank' | 'pix' | 'ars' | 'crypto' | 'more'
/** The rows of the Add picker and of the card's funding step. */
export type AddMoneyPickerMethod = Extract<AddMoneyMethod, 'ars' | 'pix' | 'bank' | 'crypto'>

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
    const drawerMethods: AddMoneyMethod[] = []
    // Bank accounts show wherever the user can hold or open one (the owner, 15 Nov), as on the picker:
    // the row alone never moves a user to the drawer, which still needs something ready or a payment.
    const accountsOffered = input.standingEnabled || ready.account.length > 0
    if (arsRow) drawerMethods.push('ars')
    if (pixRow === 'first') drawerMethods.push('pix')
    if (accountsOffered) drawerMethods.push('account')
    // A one-time bank transfer is never a drawer row (the owner, 15 Nov): the picker's bank row, behind
    // "More ways to add money", reaches it. A ready one still makes the user returning.
    if (pixRow === 'after-bank') drawerMethods.push('pix')
    if (input.cryptoReady) drawerMethods.push('crypto')
    const usable = drawerMethods.length > 0
    if (usable && returning) drawerMethods.push('more')
    const pickerMethods: AddMoneyPickerMethod[] = []
    if (arsRow) pickerMethods.push('ars')
    if (pixRow === 'first') pickerMethods.push('pix')
    // One bank row for everybody (the owner, 25 Nov, Release 170.2): it opens the bank hub, where a
    // country leads to the reusable account when the user holds or can open one, else to the one-time
    // transfer (`useDepositCountryRouting`). The user never chooses between the two by name.
    pickerMethods.push('bank')
    if (pixRow === 'after-bank') pickerMethods.push('pix')
    pickerMethods.push('crypto')
    return {
        entry: usable && returning ? ('drawer' as const) : ('picker' as const),
        ready,
        drawerMethods,
        pickerMethods,
    }
}

/**
 * The bank row of the Add lists (TASK-25133, spec 6.5), read from the word of the bank accounts the
 * user asked for (`askedBankAccounts`):
 * - `before-id-check`: nothing asked and the ID check not done; the row offers a US dollar account after it.
 * - `not-asked`: verified, nothing asked; the row offers a US dollar account.
 * - `works`: one account is Available; the row is today's bank transfer, with the working currencies.
 * - `status`: the asked accounts wait or need something; the row shows the word as a pill.
 * - `unknown`: no report, or no bank account is offered here; the row is today's bank transfer.
 */
export type BankRowState =
    | { kind: 'before-id-check' | 'not-asked' | 'unknown' }
    | { kind: 'works'; currencies: string[] }
    | { kind: 'status'; word: Exclude<StatusWord, 'available' | 'not_set_up'>; usd: boolean }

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
 * come from `statusWord`; `held` is the word of each standing account the user holds, by currency
 * (`heldAccountWord`).
 */
export function addMoneyRowStates(input: {
    report: FeatureReport | undefined
    held: Readonly<Partial<Record<string, StatusWord>>>
    identityVerified: boolean
}): AddMoneyRowStates {
    const { report, held, identityVerified } = input
    const opensAfterIdCheck = (word: StatusWord | null) => !identityVerified && (word === null || word === 'not_set_up')
    const local = (currency: 'ARS' | 'BRL'): LocalRowState => {
        const word = held[currency] ?? (report ? statusWord(accountEntry(report, 'local', currency)) : null)
        return { word, beforeIdCheck: opensAfterIdCheck(word) }
    }
    return { bank: bankRowState(report, held, opensAfterIdCheck), ars: local('ARS'), pix: local('BRL') }
}

function bankRowState(
    report: FeatureReport | undefined,
    held: Readonly<Partial<Record<string, StatusWord>>>,
    opensAfterIdCheck: (word: StatusWord | null) => boolean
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
            return {
                kind: 'works',
                currencies: asked.filter((account) => account.word === 'available').map((account) => account.currency),
            }
        default:
            return { kind: 'status', word, usd: asked.some((account) => account.currency === 'USD') }
    }
}
