import { parseFiniteNumber } from '@/lib/money'
import { corridorFromRailId, DEPOSIT_RAILS } from './rails'
import type { DepositAccountView } from './types'

export const EXAMPLE_AMOUNT = 20

/**
 * ACH, wire, FedNow, Faster Payments, SPEI and Bre-B start only from a bank in the account's own country. An owner
 * who lives elsewhere has no such bank as a rule, so the opened screen leads with sharing the details instead.
 */
export function ownerLivesAbroad({ railId }: DepositAccountView, residenceIso2s: string[]): boolean {
    const corridor = corridorFromRailId(railId)
    if (!corridor || corridor === 'SEPA_EU') return false
    return !residenceIso2s.includes(DEPOSIT_RAILS[corridor].flagIso2.toUpperCase())
}

/**
 * Only SEPA and ACH offer an amount. For every other method we open the
 * actual details first, including the holder, limits and any reference.
 */
export function firstTransfer({ currency, railId, instructions, matching, rules }: DepositAccountView) {
    const corridor = corridorFromRailId(railId)
    if (!corridor || DEPOSIT_RAILS[corridor].currency !== currency || !instructions || !rules?.ownAccount.allowed)
        return
    if (
        matching.nameOnAccount !== 'user' &&
        !(corridor === 'FASTER_PAYMENTS_GB' && matching.nameOnAccount === 'provider')
    )
        return
    if (instructions.depositMessage && corridor !== 'BANK_TRANSFER_CO') return
    if (rules.feePercent && (currency !== 'EUR' || parseFiniteNumber(rules.feePercent) === null)) return

    const { paymentRails, accountNumber, routingNumber, sortCode, iban, clabe, breBKey, depositMessage } = instructions
    const canSuggestAmount =
        !rules.ownAccount.max &&
        !rules.max &&
        !rules.monthlyLimit &&
        (!rules.min ||
            (rules.min.currency === currency && (parseFiniteNumber(rules.min.amount) ?? Infinity) <= EXAMPLE_AMOUNT))

    switch (corridor) {
        case 'SEPA_EU':
            if (canSuggestAmount && paymentRails.includes('sepa') && iban?.trim()) {
                return { title: 'trial', first: 'iban', second: 'sepa', iban: iban.replace(/\s/g, '') } as const
            }
            return
        case 'ACH_US':
            if (!accountNumber?.trim() || !routingNumber?.trim()) return
            // A USD account can support several methods. Prefer an incoming ACH transfer.
            if (paymentRails.includes('ach_push')) {
                if (canSuggestAmount) return { title: 'trial', first: 'numbers', second: 'ach' } as const
                return
            }
            if (paymentRails.includes('fednow')) {
                return { title: 'instantTitle', first: 'numbers', second: 'instant' } as const
            }
            if (paymentRails.includes('wire')) {
                return { title: 'wireTitle', first: 'wireDetails', second: 'wire' } as const
            }
            return
        case 'FASTER_PAYMENTS_GB':
            if (
                paymentRails.includes('faster_payments') &&
                instructions.accountHolderName.trim() &&
                sortCode?.trim() &&
                accountNumber?.trim()
            ) {
                return { title: 'gbpTitle', first: 'gbpDetails', second: 'gbp' } as const
            }
            return
        case 'SPEI_MX':
            if (paymentRails.includes('spei') && clabe?.trim()) {
                return { title: 'mxnTitle', first: 'mxnDetails', second: 'mxn' } as const
            }
            return
        case 'BANK_TRANSFER_CO':
            if (!paymentRails.includes('bre_b') || !breBKey?.trim()) return
            if (depositMessage) {
                return { title: 'copTitle', first: 'copReferenceDetails', second: 'copReference' } as const
            }
            return { title: 'copTitle', first: 'copDetails', second: 'cop' } as const
    }
    return undefined
}
