import type { DepositReturnReasonCode } from '@/components/TransactionDetails/transaction-types'

type PixReturnAdviceKey = 'returnedBody' | 'returnedBankNotAccepted' | 'returnedPayerNotAccepted'

/** The `pix.deposit` sentence that says what the payer changes, for each reason they can act on. */
const RETURN_ADVICE_KEYS: Partial<Record<DepositReturnReasonCode, PixReturnAdviceKey>> = {
    third_party: 'returnedBody',
    bank_not_accepted: 'returnedBankNotAccepted',
    payer_not_accepted: 'returnedPayerNotAccepted',
}

/**
 * What a returned Pix tells its payer: one sentence for the deposit screen and the receipt. Undefined
 * for a reason with no advice of its own, or one this app version does not know: each screen then
 * shows its general line.
 */
export const pixReturnAdviceKey = (reason: DepositReturnReasonCode | undefined) => reason && RETURN_ADVICE_KEYS[reason]
