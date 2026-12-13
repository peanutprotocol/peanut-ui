import type { Hex } from 'viem'
import type { UnsignedUserOperation } from './smartSpendPreparation'

/**
 * A user operation prepared before the tap that pays it (TASK-25863): nonce and gas are filled on a
 * preview sponsorship, which uses no sponsorship policy; nothing is signed and nothing is sent. A send uses
 * it only when it is for the same client and exactly the calls that send encodes, and young enough, and
 * then only with the one consuming sponsorship it takes before the prompt (`handleSendUserOpEncoded`),
 * whose failure ends the send; else it prepares the op again. It never decides what is signed: the send's
 * own calls do.
 */
export interface PreparedUserOp {
    /** The kernel client it was prepared with. A rebuilt client is another signer. */
    client: object
    /** The calls as the account encoded them. */
    callData: Hex
    /** The op as viem prepared it, with its stub signature and its preview sponsorship, never signed as such. */
    op: UnsignedUserOperation
    /** When the preparation started, on this device's clock, in ms. */
    preparedAt: number
}

/** The wallet's own limit. A flow applies its own, shorter rule on top. */
export const PREPARED_USER_OP_MAX_AGE_MS = 120_000

/** Whether a send that signs with `client` may sign the prepared op: made with that client, at most 120 s ago. */
export function isPreparedUserOpUsable(prepared: PreparedUserOp, client: object, now: number = Date.now()): boolean {
    if (prepared.client !== client) return false
    const age = now - prepared.preparedAt
    // a clock that went back proves no age
    return age >= 0 && age <= PREPARED_USER_OP_MAX_AGE_MS
}

/**
 * The account moved between the preparation and the tap: its nonce is spent, or its own USDC no longer
 * covers the spend. Thrown before the op leaves, so nothing was sent.
 */
export class WalletChangedError extends Error {
    constructor() {
        super('The wallet changed since the payment was prepared')
        this.name = 'WalletChangedError'
    }
}

/**
 * The open answered something the prepared op may not fund: another payment or commitment, moved
 * figures, too little of Rhino's quote left, or a payment this device may have sent. Thrown by a flow's
 * gate before the op leaves, so nothing was sent.
 */
export class PreparedPaymentRefusedError extends Error {
    constructor() {
        super('The opened payment is not the one the op was prepared for')
        this.name = 'PreparedPaymentRefusedError'
    }
}
