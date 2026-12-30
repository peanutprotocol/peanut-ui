import type { DepositInstructions } from './types'

/** How a screen names one bank account: "**** 3000". The space never breaks. */
export const maskedDigits = (last4: string) => `****\u00a0${last4}`

/** The last four digits of what the owner gives to payers, as the API reads them for a closed account. */
export function accountLast4(instructions?: DepositInstructions): string | undefined {
    const number = instructions?.iban ?? instructions?.accountNumber ?? instructions?.clabe
    return number?.replace(/\s/g, '').match(/\d{4}$/)?.[0]
}
