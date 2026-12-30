'use client'

import { parseAsString, useQueryState } from 'nuqs'

/**
 * The USD of this withdrawal, carried in the URL (`?amount=50`) across every
 * /withdraw/* route so downstream screens honor it instead of re-collecting it
 * (TASK-21664 / TASK-21665). On a bank review it is the total that leaves the
 * balance, any fee included: "Withdraw $<balance>", an old link. Empty string
 * means "not entered yet".
 */
export function useWithdrawAmount() {
    return useQueryState('amount', parseAsString.withDefault(''))
}

/**
 * What the bank must get, as the user typed it, in the destination currency
 * (`?destinationAmount=2000`, TASK-23054; dollars too since TASK-26382). Set
 * instead of `amount`; the review step quotes the total for it.
 */
export function useWithdrawDestinationAmount() {
    return useQueryState('destinationAmount', parseAsString.withDefault(''))
}
