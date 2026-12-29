'use client'

import { validateNumericResponse } from '@/lib/numeric-response'

/**
 * Deposit accounts — bank details the user holds and hands to whoever pays
 * them.
 *
 * The backend returns `matching` and `instructions` and nothing about the
 * provider, so every screen renders each corridor from the same two policy
 * fields. See `src/features/deposit-accounts/types.ts` for why those two
 * decide what the app is allowed to say.
 */

import { parseDepositAccounts, type DepositAccountsBody } from '@/services/deposit-accounts-response'
import { type ApiDecoder, decodeApiResponseOrThrow, openApiDecoder } from '@/utils/api-decode'
import { pointerFragment } from '@/utils/json-shape'
import type { FeatureReverificationConflict } from '@/app/actions/types/kyc-reverification.types'
import { apiFetch } from '@/utils/api-fetch'
import { kycClientHeaders } from '@/utils/kyc-client-headers'
import { featureReverificationConflict } from '@/utils/kyc-reverification'
import type {
    ClaimableCorridor,
    DepositAccount,
    ExtraAccounts,
    UnavailableCorridor,
} from '@/features/deposit-accounts/types'
import type { paths } from '@/types/api.generated'

type ClaimResponse = paths['/users/deposit-accounts']['post']['responses'][200]['content']['application/json']

const DEPOSIT_ACCOUNTS_DECODER: ApiDecoder<DepositAccountsBody> = {
    name: 'GET /users/deposit-accounts',
    decode(value: unknown) {
        const parsed = parseDepositAccounts(value)
        return parsed.ok
            ? { ok: true, data: parsed.value }
            : { ok: false, pointer: parsed.pointer, reason: pointerFragment(parsed.pointer) }
    },
}
const DEPOSIT_CLAIM_DECODER = openApiDecoder('POST /users/deposit-accounts')
type RenewResponse =
    paths['/users/deposit-accounts/{id}/renew']['post']['responses'][200]['content']['application/json']
const DEPOSIT_RENEW_DECODER = openApiDecoder('POST /users/deposit-accounts/{id}/renew')
const DEPOSIT_KEEP_DECODER = openApiDecoder('POST /users/deposit-accounts/{id}/keep')

/**
 * One read answers both questions the flow asks: what the user already holds,
 * and what the corridors they do not hold would promise a payer. The second
 * comes from the same resolver as the first, so the claim step states the
 * terms rather than promising them later.
 */
export interface DepositAccountsSnapshot {
    accounts: DepositAccount[]
    claimable: ClaimableCorridor[]
    /**
     * Why the backend withholds a corridor. Empty on an API that predates it,
     * and empty is not "everything is on offer": a corridor it would not guess
     * about is in no list at all.
     */
    unavailable: UnavailableCorridor[]
    /** this user's own account limit, which support can raise; absent on an API that predates it */
    accountLimit?: number
    /** the accounts the cap counts, as the backend counts them; absent on an API that predates it */
    accountsHeld?: number
    /** what one more account costs, and the payments under way; absent while paid accounts are off */
    extraAccounts?: ExtraAccounts
}

const countOrUndefined = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined

export async function fetchDepositAccounts(): Promise<DepositAccountsSnapshot> {
    const response = await apiFetch('/users/deposit-accounts', { method: 'GET' })
    // a failed read: the add-money lists offer no held account, and the accounts screen shows its error
    const body = await decodeApiResponseOrThrow(response, DEPOSIT_ACCOUNTS_DECODER, {
        route: '/users/deposit-accounts',
        method: 'GET',
        fallbackMessage: 'Could not load accounts',
        invalidShapeMessage: 'The deposit accounts have the wrong shape.',
    })
    // An API that predates the preview sends no `claimable` at all. The claim
    // step then states no terms, which is what it did before this field
    // existed — never a row of defaults the screen would read as promises.
    const claimable = body.claimable ?? []
    return {
        accounts: body.depositAccounts,
        // an account that costs money is offered only with its price
        claimable: body.extraAccounts?.offer
            ? claimable
            : claimable.map(({ extra: _extra, ...corridor }): ClaimableCorridor => corridor),
        unavailable: body.unavailable ?? [],
        accountLimit: countOrUndefined(body.accountLimit),
        accountsHeld: countOrUndefined(body.accountsHeld),
        extraAccounts: body.extraAccounts,
    }
}

/**
 * What a claim came back with.
 *
 * Opening the account is one of three answers. Two corridors need a review at
 * the provider that the tap itself asks for, and the answer is then a wait, or
 * a list of things the user has to supply — never an account.
 */
export type DepositClaimResult = ClaimResponse

export class DepositClaimReverificationError extends Error {
    constructor(readonly reverification: FeatureReverificationConflict) {
        super(reverification.userMessage)
        this.name = 'DepositClaimReverificationError'
    }
}

/**
 * Claim the account for one corridor. Idempotent backend-side: claiming twice
 * returns the same account rather than opening a second one, and a corridor
 * whose review is already under way is not asked for again, so a double tap is
 * harmless either way.
 *
 * `swapFrom` is the user's one, never used account: the API closes it first and
 * then opens this one.
 */
export async function claimDepositAccount(method: string, swapFrom?: string): Promise<DepositClaimResult> {
    return postClaim({ method, ...(swapFrom ? { swapFrom } : {}) })
}

/**
 * Open, or switch on, an account above the free ones. The same call starts, continues and finishes: it answers
 * with the charge to pay, then with the account. Repeating it charges nothing.
 */
export async function orderExtraAccount(method: string): Promise<DepositClaimResult> {
    return postClaim({ method, payExtra: true })
}

async function postClaim(claim: { method: string; swapFrom?: string; payExtra?: true }): Promise<DepositClaimResult> {
    const response = await apiFetch('/users/deposit-accounts', {
        method: 'POST',
        headers: kycClientHeaders(),
        body: JSON.stringify(claim),
        offeredStep: { step: 'deposit_account', family: claim.method, follows: ['entry'] },
    })
    if (response.status === 409) {
        let body: unknown = null
        try {
            body = JSON.parse(await response.clone().text())
        } catch {
            body = null
        }
        const reverification = featureReverificationConflict(response.status, body)
        if (reverification) throw new DepositClaimReverificationError(reverification)
    }
    const decoded = await decodeApiResponseOrThrow(response, DEPOSIT_CLAIM_DECODER, {
        route: '/users/deposit-accounts',
        method: 'POST',
        fallbackMessage: 'Could not open the account',
        invalidShapeMessage: 'The deposit account response has the wrong shape.',
    })
    return validateNumericResponse(decoded)
}

/**
 * Keep an account that is about to close because no money arrived in it, and say until when.
 * A repeated tap changes nothing.
 */
export async function keepDepositAccount(id: string): Promise<string> {
    const response = await apiFetch(`/users/deposit-accounts/${encodeURIComponent(id)}/keep`, { method: 'POST' })
    const { closesAt } = await decodeApiResponseOrThrow(response, DEPOSIT_KEEP_DECODER, {
        route: '/users/deposit-accounts/{id}/keep',
        method: 'POST',
        fallbackMessage: 'Could not keep the account',
        invalidShapeMessage: 'The keep response has the wrong shape.',
    })
    return closesAt
}

/** What paying again for an account came back with. Works as `orderExtraAccount`: call, pay, call again. */
export type DepositRenewResult = RenewResponse

export async function renewDepositAccount(id: string): Promise<DepositRenewResult> {
    const response = await apiFetch(`/users/deposit-accounts/${encodeURIComponent(id)}/renew`, { method: 'POST' })
    return decodeApiResponseOrThrow(response, DEPOSIT_RENEW_DECODER, {
        route: '/users/deposit-accounts/{id}/renew',
        method: 'POST',
        fallbackMessage: 'Could not renew the account',
        invalidShapeMessage: 'The renew response has the wrong shape.',
    })
}
