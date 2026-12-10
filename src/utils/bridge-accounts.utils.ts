import { supportedBridgeTokensDictionary, supportedBridgeChainsDictionary } from '@/constants/cashout.consts'
import { areEvmAddressesEqual } from '@/utils/general.utils'
import { isIBAN } from 'validator'
import { apiFetch } from '@/utils/api-fetch'
import { type Account } from '@/interfaces/interfaces'

export async function validateIban(iban: string): Promise<boolean> {
    return isIBAN(iban.replace(/\s+/g, ''))
}

/**
 * A Polish account number, completed to its IBAN.
 *
 * Polish banks print the account number (NRB) as 26 digits: the IBAN without
 * its "PL". People type it as printed, and the form called it invalid
 * (TASK-25794). No other euro country prints its IBAN without the letters, and
 * a guess across all of them would match a half-typed number.
 *
 * Any other value comes back unchanged.
 */
export function withPolishIbanCountry(value: string): string {
    const compact = value.replace(/\s+/g, '')
    return /^\d{26}$/.test(compact) && isIBAN(`PL${compact}`) ? `PL${value.trim()}` : value
}

/** True for an entry of digits only: an IBAN with no country letters. */
export function lacksIbanCountry(value: string): boolean {
    return /^\d+$/.test(value.replace(/\s+/g, ''))
}

export function getBridgeTokenName(chainId: string, tokenAddress: string): string | undefined {
    const token = supportedBridgeTokensDictionary
        .find((chain) => chain.chainId === chainId)
        ?.tokens.find((token) => areEvmAddressesEqual(token.address, tokenAddress))
        ?.token.toLowerCase()

    return token ?? undefined
}

export function getBridgeChainName(chainId: string): string | undefined {
    const chain = supportedBridgeChainsDictionary.find((chain) => chain.chainId === chainId)?.chain
    return chain ?? undefined
}

export async function validateBankAccount(bankAccount: string): Promise<boolean> {
    const bankAccountNumber = bankAccount.replace(/\s/g, '')
    const response = await apiFetch('/validate-bank-account-number', {
        method: 'POST',
        body: JSON.stringify({ bankAccountNumber }),
    })

    if (response.status !== 200) {
        return false
    } else {
        return true
    }
}

export function isValidRoutingNumber(routingNumber: string): boolean {
    // a valid routing number must be a 9-digit number
    if (!/^\d{9}$/.test(routingNumber)) {
        return false
    }

    const digits = routingNumber.split('').map(Number)
    let sum = 0

    // the checksum is calculated as follows:
    // (3 * (d1 + d4 + d7) + 7 * (d2 + d5 + d8) + 1 * (d3 + d6 + d9)) mod 10 = 0
    for (let i = 0; i < digits.length; i++) {
        const digit = digits[i]
        switch (i % 3) {
            case 0: // digits 1, 4, 7
                sum += digit * 3
                break
            case 1: // digits 2, 5, 8
                sum += digit * 7
                break
            case 2: // digits 3, 6, 9
                sum += digit * 1
                break
        }
    }

    return sum % 10 === 0
}

/**
 * Validates a UK sort code (6 digits, optionally formatted as XX-XX-XX)
 */
export function isValidSortCode(sortCode: string): boolean {
    // remove dashes and spaces
    const cleaned = sortCode.replace(/[-\s]/g, '')
    // must be exactly 6 digits
    return /^\d{6}$/.test(cleaned)
}

/**
 * Validates a UK bank account number (6-8 digits, zero-padded to 8 for processing)
 */
export function isValidUKAccountNumber(accountNumber: string): boolean {
    // remove spaces
    const cleaned = accountNumber.replace(/\s/g, '')
    // uk account numbers are 6-8 digits (legacy accounts may have 6-7, padded to 8 downstream)
    return /^\d{6,8}$/.test(cleaned)
}

/**
 * Why the API switched a saved bank account off, when the only fix is to add
 * the same account again (peanut-api-ts src/bridge/automatic-reactivation.ts):
 *  - it belongs to an earlier provider customer of the user (TASK-23054);
 *  - the API deleted it at the provider to replace it, and the re-create
 *    failed (TASK-23477, peanut-api-ts#1832). The provider no longer has it;
 *  - support removed it at the provider. It does not come back on its own.
 */
const RE_ADDABLE_DEACTIVATION_REASONS: ReadonlySet<string> = new Set([
    'not_owned_by_current_bridge_customer',
    'bridge_account_replacement_pending',
    'removed_by_support',
])

/**
 * False for a saved bank account the API switched off for one of the reasons
 * above. Hiding it lets the user add the same account again.
 */
export function isUsableSavedAccount(account: Pick<Account, 'deactivationReason'>): boolean {
    return !account.deactivationReason || !RE_ADDABLE_DEACTIVATION_REASONS.has(account.deactivationReason)
}
