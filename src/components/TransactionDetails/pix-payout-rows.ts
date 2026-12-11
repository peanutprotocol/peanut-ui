import { PROVIDERS } from '@/constants/providers.consts'
import { personFrom } from '@/lib/person/person'
import type { WirePerson } from '@/lib/person/person.types'
import type { ProviderId } from '@/types/provider.types'
import { type TransactionDetails } from './transactionTransformer'
import { normalizeMerchantName } from './transaction-details.utils'

/** The provider legal entity and settlement bank that send outgoing Pix payouts. */
export interface PixPayoutPayer {
    legalName: string
    taxId: string
    bank: string
}

/**
 * The bank-level payer behind a Pix payout, read from the provider registry.
 * Null when the provider has no confirmed legal entity, tax ID, or settlement bank.
 */
export function pixPayoutPayer(providerId: ProviderId | null | undefined): PixPayoutPayer | null {
    if (!providerId) return null
    const provider = PROVIDERS[providerId]
    if (!provider?.legalName || !provider.taxId || !provider.payoutBank) return null
    return {
        legalName: provider.legalName,
        taxId: provider.taxId,
        bank: provider.payoutBank,
    }
}

/**
 * The sender a receipt names: the full name when Show full name is on, else the username. The
 * owner's own views (the drawer, the owner's PDF) pass the owner's profile, which carries the
 * setting. Every other view reads the entry's sender, to whom the API already applied it.
 */
export function receiptSenderName(
    transaction: Pick<TransactionDetails, 'extraDataForDrawer'>,
    owner: WirePerson | null | undefined
): string | undefined {
    if (owner) return personFrom(owner)?.displayName
    return transaction.extraDataForDrawer?.senderName
}

/** The rows a Pix payout receipt adds; an absent value is an absent row. */
export interface PixPayoutRows {
    from?: string
    to?: string
    bank?: string
    /** The Pix end-to-end id, once the payout settled. */
    endToEndId?: string
}

/**
 * The rows of an Avenia Pix payout receipt (TASK-25651, D3 and D4): one config for the details card
 * and the PDF. Null for any other entry, Manteca and Bridge Pix included: only an Avenia payout
 * carries `pixPayout`.
 * - From: the sender (`receiptSenderName`).
 * - To: the holder the key lookup named, or a QR payment's merchant. A payout to the user's own key
 *   names the sender instead (D3): the lookup's legal name never reaches a shared link. A
 *   withdrawal opened before the lookup's verdict was kept (`ownAccount` null) paid the user's own
 *   key too. A payout to another person's key whose holder the lookup did not name has no To row:
 *   the key row names it.
 * - Bank: the payee's bank. The Pix key itself is the account row (`receiptAccountIdentifier`).
 */
export function pixPayoutRows(
    transaction: Pick<TransactionDetails, 'extraDataForDrawer'>,
    owner: WirePerson | null | undefined
): PixPayoutRows | null {
    const payout = transaction.extraDataForDrawer?.pixPayout
    if (!payout) return null
    const from = receiptSenderName(transaction, owner)
    const holder = payout.holderName ? normalizeMerchantName(payout.holderName) : undefined
    const paidOwnKey = payout.ownAccount === true || (payout.ownAccount === null && payout.pixKey !== null && !holder)
    return {
        from,
        to: paidOwnKey ? from : holder,
        bank: payout.bankName ?? undefined,
        endToEndId: payout.endToEndId ?? undefined,
    }
}
