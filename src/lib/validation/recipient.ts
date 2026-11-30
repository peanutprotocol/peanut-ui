import { isAddress } from 'viem'

import { resolveEns } from '@/app/actions/ens'

import { AccountType } from '@/interfaces/interfaces'
import { personFrom } from '@/lib/person/person'
import { fetchProfile } from '@/lib/person/personQuery'
import { serverFetch } from '@/utils/api-fetch'
import * as Sentry from '@sentry/nextjs'
import { RecipientValidationError } from '../url-parser/errors'
import { type RecipientType, type ResolvedRecipient } from '../url-parser/types/payment'
import { isValidAddressForFamily, type WithdrawAddressFamily } from './addressFamily'
import { isArgentinePaymentAlias } from './argentine-alias'
import { isSupportedEnsName } from './ens'

export async function validateAndResolveRecipient(
    recipient: string,
    isWithdrawal: boolean = false,
    addressFamily: WithdrawAddressFamily = 'evm',
    // Destination chain for ENS resolution (ENSIP-11 per-chain addresses).
    // Omitted = mainnet record, which is correct for non-withdraw contexts.
    chainId?: string
): Promise<ResolvedRecipient> {
    // Non-EVM withdraw destinations (Solana/Tron): a base58 address is the
    // only valid input — no ENS, no usernames. The family comes from the
    // selected destination chain, never inferred from the string.
    if (addressFamily !== 'evm') {
        if (!isValidAddressForFamily(recipient, addressFamily)) {
            throw new RecipientValidationError(`Invalid ${addressFamily === 'solana' ? 'Solana' : 'Tron'} address`)
        }
        return { identifier: recipient, recipientType: 'ADDRESS', resolvedAddress: recipient, person: null }
    }

    const recipientType = getRecipientType(recipient, isWithdrawal)

    switch (recipientType) {
        case 'ENS': {
            // resolve the ENS name to address
            const resolvedAddress = await resolveEns(recipient, chainId)
            if (!resolvedAddress) {
                throw new RecipientValidationError('ENS name not found')
            }
            return {
                identifier: recipient,
                recipientType,
                resolvedAddress,
                person: null,
            }
        }

        case 'ADDRESS':
            if (!isAddress(recipient)) {
                throw new RecipientValidationError('Invalid address')
            }
            return {
                identifier: recipient,
                recipientType,
                resolvedAddress: recipient,
                person: null,
            }

        case 'USERNAME': {
            recipient = recipient.toLowerCase()
            // Single source of truth: getByUsername (GET /users/username/:username)
            // is the same resource the lookUpPeanutUsername pre-check hits, and it
            // 404s for unknown AND deactivated (deletion-requested) usernames — so one
            // fetch validates and resolves, avoiding a duplicate round-trip. It goes
            // through the person cache, so the views read this same profile.
            let user
            try {
                user = await fetchProfile(recipient)
            } catch {
                throw new RecipientValidationError('Invalid Peanut username')
            }
            const address = user.accounts.find((account) => account.type === AccountType.PEANUT_WALLET)?.identifier
            return {
                identifier: recipient,
                recipientType,
                resolvedAddress: address!,
                person: personFrom(user),
            }
        }

        default:
            throw new RecipientValidationError('Recipient is not a valid ENS, address, or Peanut Username')
    }
}

export const getRecipientType = (recipient: string, isWithdrawal: boolean = false): RecipientType => {
    // Decided before ENS classification. The predicate itself defers to the
    // ENS namespace check, so a name is never claimed as an alias.
    if (isArgentinePaymentAlias(recipient)) {
        // Own-account ARS withdrawals do accept an alias; this branch is only
        // about paying someone else from the recipient field.
        throw new RecipientValidationError('Paying another person by alias is not supported', 'ARGENTINE_ALIAS')
    }

    if (isSupportedEnsName(recipient)) {
        return 'ENS'
    }

    if (recipient.startsWith('0x')) {
        if (isAddress(recipient)) {
            return 'ADDRESS'
        }
        throw new RecipientValidationError('Invalid address')
    }

    // Withdrawals have no username branch, so anything left is free text — a
    // pasted payload, a sentence. Reject it here instead of sending it as an
    // ENS name; it could never have resolved.
    if (isWithdrawal) {
        throw new RecipientValidationError('Enter a wallet address or an ENS name', 'UNSUPPORTED_WITHDRAW_RECIPIENT')
    }

    // A dotted string that is not a supported ENS name is not a username
    // either — Peanut usernames hold no dots.
    if (recipient.includes('.')) {
        throw new RecipientValidationError('Invalid ENS name', 'INVALID_ENS')
    }

    return 'USERNAME'
}

/** `unknown` is only the API's own "no such user"; a lookup that fails any other way is `failed`, never `unknown`. */
export type UsernameLookup = 'found' | 'unknown' | 'failed'

// utility function to check if a handle is a valid, reachable peanut username
// (profile / send / request recipient validation). Uses GET, not HEAD: the GET
// route filters out deactivated (deletion-requested) accounts and 404s for them,
// whereas HEAD still reports them as existing to keep their username reserved
// (prevents reuse). Signup's availability check is a separate HEAD call.
export const lookUpPeanutUsername = async (username: string): Promise<UsernameLookup> => {
    try {
        const res = await serverFetch(`/users/username/${encodeURIComponent(username)}`, {
            method: 'GET',
        })
        if (res.status === 200) return 'found'
        // the API answers 404 for an unknown or deactivated user and 400 for a handle that is not a valid username
        if (res.status === 404 || res.status === 400) return 'unknown'
        return 'failed'
    } catch (err) {
        console.error('Error verifying peanut username:', err)
        Sentry.captureException(err)
        return 'failed'
    }
}
