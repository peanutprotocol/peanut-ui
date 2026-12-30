import type { DepositClaimResult, DepositRenewResult } from '@/services/deposit-accounts'
import type { DepositAccountView, DepositCorridor, ExtraAccountPayment } from './types'

/**
 * One paid period of an account: a new account, a paused one that comes back, or six more months of one the user
 * holds. The API owns the state. The same call starts, continues and finishes it, and repeating it is safe.
 */
export type AccountOrderAnswer = DepositClaimResult | DepositRenewResult

/** The charge behind the period: what to pay, and where its money stands. */
export type AccountOrderPayment = NonNullable<AccountOrderAnswer['payment']>

export type AccountOrderStep =
    /** nothing asked yet: the price and the button */
    | 'offer'
    /** the charge can be paid, or its payment is on its way */
    | 'pay'
    /** money is on its way and the charge is not known here yet: never "failed" */
    | 'checking'
    /** paid, and the account is being opened or switched on */
    | 'opening'
    /** only support can say what happened to the payment */
    | 'review'
    /** it did not open, and the money is coming back */
    | 'refund_owed'
    | 'refunded'
    | 'done'
    /** another check comes first (an ID check, a provider review); nothing was charged */
    | 'gated'

/** The call's last answer, kept per account: a renewal by the account's id, any other by its corridor. */
export const accountOrderKey = (userId: string | undefined, target: string) =>
    ['deposit-account-order', userId, target] as const

const UNFINISHED: ReadonlySet<ExtraAccountPayment['status']> = new Set(['confirming', 'opening', 'review'])
const isUnfinished = (payment: ExtraAccountPayment) => UNFINISHED.has(payment.status)

/** The payment the accounts read lists for this account: the unfinished one, else the last that came back. */
export function paymentFor(
    payments: readonly ExtraAccountPayment[],
    corridor: DepositCorridor,
    /** the account the user holds: only a payment for more months of it is about it */
    account?: Pick<DepositAccountView, 'id'>
): ExtraAccountPayment | undefined {
    const own = payments.filter(
        (payment) => payment.method === corridor && (!account || payment.depositAccountId === account.id)
    )
    return own.find(isUnfinished) ?? own.at(-1)
}

/** The payment of this account that still goes on: its screen opens whatever is on offer. */
export function unfinishedPayment(...args: Parameters<typeof paymentFor>): ExtraAccountPayment | undefined {
    const payment = paymentFor(...args)
    return payment && isUnfinished(payment) ? payment : undefined
}

/** Where the user is, from the call's last answer and from what the accounts read lists. */
export function accountOrderStep(
    answer: AccountOrderAnswer | undefined,
    /** the accounts read's own entry (`paymentFor`) */
    listed: ExtraAccountPayment | undefined,
    /** The wallet can have sent money before the accounts read lists it. */
    resumeChargeId?: string
): AccountOrderStep {
    if (answer?.outcome === 'opened' || answer?.outcome === 'renewed') return 'done'
    // the read can be ahead of the answer, but only about the same payment: an older refund says nothing here
    const same = !answer?.payment || answer.payment.chargeId === listed?.chargeId
    if (listed && listed.status !== 'confirming' && same && (answer?.payment || isUnfinished(listed)))
        return listed.status
    switch (answer?.outcome) {
        case undefined:
            if (resumeChargeId && resumeChargeId !== listed?.chargeId && listed?.status !== 'confirming') return 'pay'
            return listed?.status === 'confirming' ? 'checking' : 'offer'
        case 'opening':
            return 'opening'
        case 'payment_refunded':
            return answer.payment?.status === 'refunded' ? 'refunded' : 'refund_owed'
        case 'payment_required':
            if (!answer.payment) return 'checking'
            return answer.payment.status === 'review' ? 'review' : 'pay'
        default:
            return 'gated'
    }
}
