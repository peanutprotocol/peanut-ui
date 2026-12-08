// fallback account holder name for bridge onramp deposit instructions
// bridge currently doesnt return account_holder_name for faster_payments requests
export const BRIDGE_DEFAULT_ACCOUNT_HOLDER_NAME = 'Bridge Building S.A.'

// Bridge migrated its legal entity (Sp. Z.o.o. -> S.A.) on 2026-06-27. Their
// SEPA deposit instructions can still return the stale old name, and Faster
// Payments omits the name entirely. Map both cases to the current entity so the
// sender's Confirmation-of-Payee check matches (Banking Circle accepts either,
// so payments still settle — this only removes the name-mismatch warning).
// ponytail: drop the legacy check once Bridge's API stops returning "Z.o.o."
export const resolveBridgeAccountHolderName = (name?: string | null): string => {
    if (!name || name.toLowerCase().replace(/[\s.]/g, '').includes('zoo')) {
        return BRIDGE_DEFAULT_ACCOUNT_HOLDER_NAME
    }
    return name
}

// minimum amount requirements for different payment methods (in USD)
export const MIN_BANK_TRANSFER_AMOUNT = 5
export const MIN_MERCADOPAGO_AMOUNT = 5
export const MIN_PIX_AMOUNT = 5

/**
 * Single source for the per-rail fiat claim minimums. Everything that reasons
 * about them (validateMinimumAmount, the claim action list, the send-time
 * below-minimum warning) derives from this map, so a per-rail divergence
 * changes every consumer together. The send-time warning copy names all three
 * rails as one class — a test pins the values equal so a divergence forces
 * that copy to be revisited rather than silently changing the gate.
 */
export const CLAIM_RAIL_MINIMUMS = {
    bank: MIN_BANK_TRANSFER_AMOUNT,
    mercadopago: MIN_MERCADOPAGO_AMOUNT,
    pix: MIN_PIX_AMOUNT,
} as const

// deposit limits for manteca regional onramps (in USD)
export const MAX_MANTECA_DEPOSIT_AMOUNT = 2000
export const MIN_MANTECA_DEPOSIT_AMOUNT = 1

// withdraw limits for manteca regional offramps (in USD)
export const MAX_MANTECA_WITHDRAW_AMOUNT = 2000
export const MIN_MANTECA_WITHDRAW_AMOUNT = 1

// QR payment limits for manteca (PIX, MercadoPago, QR3)
export const MIN_MANTECA_QR_PAYMENT_AMOUNT = 0.1 // Manteca provider minimum
export const MAX_QR_PAYMENT_AMOUNT_FOREIGN = 2000 // max per transaction for foreign users

// PIX network minimum payment amount (in BRL, not USD)
export const MIN_PIX_AMOUNT_BRL = 1

/**
 * Eligibility gate for the "vs card" comparison surfaces (`hasCardMarkupComparison`).
 *
 * The comparison itself is computed live in the backend at `GET /fx/card-markup`
 * (see mono `engineering/api/fx.md`), comparing Peanut's rate against Visa's
 * foreign-card tourist rate for ARS. No static fallback percentage is kept here:
 * if live rates are unavailable or stale, callers hide the comparison.
 *
 * BRL is excluded on purpose. A foreign card paying in BRL in Brazil pays no
 * IOF, and Peanut's own data plus live Visa BRL quotes show a BRL purchase
 * costs about the same on a foreign card and on Pix. No percentage and no card
 * comparison may be shown for Brazil (mono `product/pricing.md`, row B-4).
 *
 * Only currencies with a real card-vs-local-rail gap belong here. USD / EUR /
 * GBP / MXN spend doesn't show a meaningful enough delta to be a marketing
 * point and should NOT be added.
 */
export const CARD_COMPARISON_CURRENCIES: ReadonlySet<string> = new Set(['ARS'])

/**
 * validate if amount meets minimum requirement for a payment method
 * @param amount - amount in USD
 * @param methodId - payment method identifier
 * @returns true if amount is valid, false otherwise
 *
 * Deliberately fails OPEN for method ids without a static minimum: the crypto
 * path ('exchange-or-wallet') has per-chain floors known only from the SDA
 * response, enforced in RhinoDepositView once that response arrives.
 */
export const validateMinimumAmount = (amount: number, methodId: string): boolean => {
    return amount >= ((CLAIM_RAIL_MINIMUMS as Record<string, number>)[methodId] ?? 0)
}
