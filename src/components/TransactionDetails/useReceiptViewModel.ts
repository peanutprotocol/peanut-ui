'use client'

import { useMemo } from 'react'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import {
    isPixAccountType,
    isSameReceiptMinute,
    parseWireAmount,
    receiptStatusDate,
    type TransactionDetailsRowKey,
    transactionDetailsRowKeys,
} from '@/components/TransactionDetails/transaction-details.utils'
import {
    isSettledConversion,
    receiptConvertedAmount,
    receiptExchangeRate,
} from '@/components/TransactionDetails/receipt-conversion.utils'
import {
    hasPublicReceipt,
    hasResolvableReceiptDocument,
    isCardPaymentEntry,
    isCardSpend as isCardSpendTransaction,
    isCryptoWithdrawal,
    isMantecaOnrampEntry,
    isOnrampEntry,
    isPixPayout,
    isQRPayment as isQRPaymentTransaction,
    isRequestEntry,
    isSendLinkEntry,
} from '@/components/TransactionDetails/transaction-predicates'
import { type ReceiptSurface } from '@/components/TransactionDetails/transaction-types'
import { pixPayoutRows, type PixPayoutRows } from '@/components/TransactionDetails/pix-payout-rows'
import { hasCardPaymentRowsContent } from '@/components/TransactionDetails/provider-rows/CardPaymentRows'
import { countryData } from '@/components/AddMoney/consts'
import { getContributorsFromCharge, formatCurrency } from '@/utils/general.utils'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN_SYMBOL } from '@/constants/zerodev.consts'
import { useOptionalAuth } from '@/context/authContext'
import type { ProviderId } from '@/types/provider.types'
import { providerIdForTransaction } from '@/utils/provider.utils'

const ALL_ROWS_HIDDEN = transactionDetailsRowKeys.reduce(
    (acc, key) => {
        acc[key] = false
        return acc
    },
    {} as Record<TransactionDetailsRowKey, boolean>
)

export interface ReceiptViewModel {
    /** Status / type predicates the receipt branches on. */
    isGuestBankClaim: boolean
    isPendingBankRequest: boolean
    isPeanutWalletToken: boolean
    isPendingRequestee: boolean
    isPendingRequester: boolean
    isPendingSentLink: boolean
    isQRPayment: boolean
    isCardSpend: boolean

    /** Country resolved from the transaction's currency code (used by the
     *  Manteca deposit-info row for the country-specific address label). */
    country: (typeof countryData)[number] | undefined

    /** The provider that moved the money, named in the details card's Provider row. */
    providerId: ProviderId | null

    /** Per-row visibility config — drives rendering. Dividers between rows
     *  come from the details card's `divide-y`, so no last-row border logic. */
    rowVisibilityConfig: Record<TransactionDetailsRowKey, boolean>

    /** The Transaction ID row takes the address row's place at the top of the card. */
    leadsWithTxId: boolean

    /** The From, To, Bank and Pix transaction ID values of an Avenia Pix payout; null otherwise. */
    pixPayoutRows: PixPayoutRows | null

    /** Whether the account row copies its identifier. A Pix key copies for its owner only: anyone
     *  else reads the viewer-safe copy the API sends. A guest bank claim shows the account unmasked
     *  and copies nothing. */
    accountCopyable: boolean

    /** Whether the share-receipt button should render at all. */
    shouldShowShareReceipt: boolean

    /** Whether the Download-PDF affordance should render — the share gate's
     *  conditions in the app; on the public receipt, only when the API serves
     *  the entry's PDF to anyone with the link (sharing is moot there). */
    shouldShowDownloadPdf: boolean

    /** Request-pot contributor list — empty array when not a request pot. */
    requestPotContributors: ReturnType<typeof getContributorsFromCharge>

    /** "$1,234.56" — pre-formatted to keep the receipt JSX trivial. */
    formattedTotalAmountCollected: string
}

/**
 * Derived state for the receipt in one place — keeps the component focused on
 * JSX + callbacks. Pure: no IO, no effects. Memoized on `transaction`,
 * `isPublic` and `surface`.
 */
export function useReceiptViewModel(
    transaction: TransactionDetails | null,
    { isPublic, surface }: { isPublic: boolean; surface: ReceiptSurface }
): ReceiptViewModel {
    const isGuestBankClaim = useMemo(
        () => transaction?.extraDataForDrawer?.bridgeFlow === 'BANK_SEND_LINK_CLAIM',
        [transaction]
    )

    const isPendingBankRequest = useMemo(
        () =>
            !!transaction &&
            transaction.status === 'pending' &&
            isRequestEntry(transaction) &&
            transaction.extraDataForDrawer?.fulfillmentType === 'bridge',
        [transaction]
    )

    const isPendingRequestee = useMemo(
        () =>
            !!transaction &&
            transaction.status === 'pending' &&
            isRequestEntry(transaction) &&
            transaction.extraDataForDrawer?.originalUserRole === EHistoryUserRole.SENDER &&
            // the unlock payment is paid on its own checkout, never from here
            !transaction.extraDataForDrawer?.isPeanutCharge &&
            !transaction.extraDataForDrawer?.fulfillmentType,
        [transaction]
    )

    const isPendingRequester = useMemo(
        () =>
            !!transaction &&
            transaction.status === 'pending' &&
            isRequestEntry(transaction) &&
            transaction.extraDataForDrawer?.originalUserRole === EHistoryUserRole.RECIPIENT,
        [transaction]
    )

    const isPendingSentLink = useMemo(
        () =>
            !!transaction &&
            transaction.status === 'pending' &&
            isSendLinkEntry(transaction) &&
            transaction.extraDataForDrawer?.originalUserRole === EHistoryUserRole.SENDER,
        [transaction]
    )

    // Hide the token+network row when token = USDC on Arb (the wallet's
    // native pair) — noise for every Peanut-internal flow.
    const isPeanutWalletToken = useMemo(() => {
        if (!transaction) return false
        const tokenSymbol = transaction.tokenSymbol?.toUpperCase()
        const chainName = transaction.tokenDisplayDetails?.chainName?.toLowerCase()
        return tokenSymbol === PEANUT_WALLET_TOKEN_SYMBOL && chainName === PEANUT_WALLET_CHAIN.name.toLowerCase()
    }, [transaction])

    const country = useMemo(() => {
        if (!transaction?.currency?.code) return undefined
        return countryData.find((c) => c.currency === transaction.currency?.code)
    }, [transaction?.currency?.code])

    // A sendlink-sender row whose status is now CANCELLED is the result of
    // the sender clicking Cancel on their own link. The reclaim tx + memo +
    // attachment + token/network are all real data the user wants to see;
    // the legacy `status !== 'cancelled'` gates were aimed at bank/onramp
    // flows where cancellation reverses every line item. Keep that behaviour
    // there and exempt sendlink-sender-cancelled rows.
    const isSendLinkSenderCancelled = useMemo(
        () =>
            !!transaction &&
            transaction.status === 'cancelled' &&
            isSendLinkEntry(transaction) &&
            transaction.extraDataForDrawer?.originalUserRole === EHistoryUserRole.SENDER,
        [transaction]
    )

    // the in-app receipt is the signed-in user's own history, so their residence
    // picks the Bridge entity, but only on their own on/off-ramp
    // (providerIdForTransaction checks the flow). the /receipt page can be
    // anyone's, so it gets the brand-only record rather than the viewer's entity.
    const viewerProfile = useOptionalAuth()?.user
    const viewerResidence = viewerProfile?.residence?.verified?.country
    const providerId = useMemo(
        () => (transaction ? providerIdForTransaction(transaction, isPublic ? null : viewerResidence) : null),
        [transaction, isPublic, viewerResidence]
    )

    // the same split names the sender: the owner's profile in the app, the API's choice on the /receipt page
    const owner = isPublic ? null : viewerProfile?.user
    const pixRows = useMemo(() => (transaction ? pixPayoutRows(transaction, owner) : null), [transaction, owner])

    // The drawer of a completed crypto withdrawal opens with the explorer link, the proof of the payment;
    // the title already names the recipient. Before that the hash can be the source leg of a cross-chain
    // payout, which proves no delivery, so the address row stays.
    const leadsWithTxId =
        surface === 'drawer' &&
        transaction?.status === 'completed' &&
        !!transaction.txHash &&
        !!transaction.explorerUrl &&
        isCryptoWithdrawal(transaction) &&
        // to a Peanut user who receives it, the same entry is a deposit
        transaction.extraDataForDrawer?.originalUserRole === EHistoryUserRole.SENDER

    const rowVisibilityConfig = useMemo<Record<TransactionDetailsRowKey, boolean>>(() => {
        if (!transaction) return ALL_ROWS_HIDDEN

        // Dates: Created, plus one row for the state the receipt documents
        // (Completed / Claimed / Cancelled / Refunded / Closed). Created drops
        // out when it would print the same minute as that row. A Pix payout
        // prints one date, as the PDF does: the settlement time once paid,
        // which matches the payee's bank statement, else Created (D1).
        const statusDate = receiptStatusDate(transaction)
        const showsStatusDate = !!statusDate && statusDate.kind !== 'created'
        const createdAt = transaction.createdAt ? new Date(transaction.createdAt) : undefined
        const showsCreatedAt =
            !!createdAt &&
            !isNaN(createdAt.getTime()) &&
            !(showsStatusDate && (isPixPayout(transaction) || isSameReceiptMinute(createdAt, statusDate.date)))

        // Conversion: one row for one conversion. A settled one folds the
        // rate into the "Converted" row; a pending one keeps the estimate
        // and the rate as two rows that say different things. A small deposit
        // added to the next one was converted inside that one, so its own USD
        // amount is only today's estimate and is never stated (TASK-25496).
        // A deposit headed in the bank's currency converts nothing when the row
        // would name that same currency ("€0.40", "≈ EUR 0.40").
        const depositCurrency = transaction.extraDataForDrawer?.depositCurrency
        const showsConversion =
            !!receiptConvertedAmount(transaction) &&
            transaction.status !== 'cancelled' &&
            transaction.extraDataForDrawer?.depositKind !== 'added_to_next_deposit' &&
            !(depositCurrency && depositCurrency === transaction.currency?.code?.toUpperCase())
        const foldsRateIntoConversion = showsConversion && isSettledConversion(transaction)

        // A failed, cancelled or refunded transfer delivered nothing, so it
        // states no network fee and no received amount.
        const feeRowsApply = !['cancelled', 'failed', 'refunded'].includes(transaction.status ?? '')
        const networkFee = transaction.networkFeeDetails
        // Activity leaves out a sponsored fee: it is the default, and every
        // row would say it. The success screen still says it once.
        const showsNetworkFee =
            !!networkFee && feeRowsApply && (transaction.sourceView === 'status' || networkFee.state !== 'sponsored')
        // "Fee" and "Network fee" are one charge when they print one number.
        const feeRepeatsNetworkFee =
            showsNetworkFee &&
            networkFee?.state === 'charged' &&
            transaction.fee !== undefined &&
            parseWireAmount(networkFee.amountDisplay) === Number(transaction.fee)

        // "Show the user's own data even when the tx is in a cancelled state"
        // gate. True for everything that isn't cancelled, plus the
        // sendlink-sender-cancelled exemption — drives memo + attachment.
        const allowCancelledSenderFields = transaction.status !== 'cancelled' || isSendLinkSenderCancelled

        return {
            createdAt: showsCreatedAt,
            statusDate: showsStatusDate,
            // The payer of a deposit into the user's bank details. The name is
            // owner-only (the API withholds it from anyone else), so the row
            // is too; when the payer's bank sent no name the row says so
            // rather than disappearing.
            // A Pix payout names its sender to every viewer, through Show full name.
            from: (!isPublic && !!transaction.extraDataForDrawer?.isDepositAccountDeposit) || !!pixRows?.from,
            to: transaction.direction === 'claim_external' || !!pixRows?.to,
            bank: !!pixRows?.bank,
            pixTransactionId: !!pixRows?.endToEndId,
            tokenAndNetwork: !!(
                transaction.tokenDisplayDetails &&
                transaction.sourceView === 'history' &&
                !isPeanutWalletToken &&
                // Suppress for pending/completed sendlinks (the sender already
                // sees the token + network at the top of the drawer). Once
                // CANCELLED, surface it again — the row helps the sender
                // confirm what they reclaimed.
                !(
                    isSendLinkEntry(transaction) &&
                    transaction.extraDataForDrawer?.originalUserRole === EHistoryUserRole.SENDER &&
                    transaction.status !== 'cancelled'
                ) &&
                transaction.status !== 'refunded'
            ),
            // The on-chain hash belongs to the full receipt: receipt pages and
            // the PDF print it. The drawer leaves it out to keep the first
            // view short (TASK-24141), except where it replaces the address.
            txId: leadsWithTxId || (surface === 'page' && !!transaction.txHash),
            fee: transaction.fee !== undefined && transaction.status !== 'cancelled' && !feeRepeatsNetworkFee,
            // only while the payout can still arrive: a returned or failed wire paid the bank nothing
            bankReceives:
                transaction.payoutReceivedUsd !== undefined &&
                !['cancelled', 'failed', 'refunded'].includes(transaction.status ?? ''),
            provider: !!providerId,
            conversion: showsConversion,
            exchangeRate: !!receiptExchangeRate(transaction) && !foldsRateIntoConversion,
            bankAccountDetails: !!(
                !leadsWithTxId &&
                transaction.bankAccountDetails &&
                transaction.bankAccountDetails.identifier &&
                transaction.status !== 'cancelled'
            ),
            // The payer's own reference is owner-only. The backend already
            // withholds it from a public receipt, but the public page renders
            // this same component tree, so the gate is repeated here rather
            // than resting on one side alone.
            senderReference: !!(
                !isPublic &&
                transaction.direction === 'bank_deposit' &&
                transaction.extraDataForDrawer?.senderReference
            ),
            // The mirror on the way out: the reference we sent the provider.
            // The API sets it for the owner of a fiat payout only, and the
            // public projection withholds it — but the public page renders
            // this same component tree, so the gate is repeated here rather
            // than resting on one side alone.
            paymentReference: !!(!isPublic && transaction.extraDataForDrawer?.paymentReference),
            // The payer's bank finds the returned payment by it. Owner-only, as above.
            returnReference: !!(!isPublic && transaction.extraDataForDrawer?.returnReference),
            depositInstructions: !!(
                (isOnrampEntry(transaction) ||
                    (isPendingBankRequest &&
                        transaction.extraDataForDrawer?.originalUserRole === EHistoryUserRole.SENDER)) &&
                transaction.status === 'pending' &&
                transaction.extraDataForDrawer?.depositInstructions &&
                transaction.extraDataForDrawer.depositInstructions.bank_name
            ),
            peanutFee: false,
            points: !!(transaction.points && transaction.points > 0 && transaction.status !== 'cancelled'),
            // Sender-side sendlink rows keep their memo + attachment after
            // cancel — the data belongs to the sender, not the (never-arrived)
            // recipient. Bank/onramp cancellations hide these as before.
            comment: !!(transaction.memo?.trim() && allowCancelledSenderFields),
            networkFee: showsNetworkFee,
            recipientReceives:
                transaction.recipientReceivesUsd !== undefined && networkFee?.state === 'charged' && feeRowsApply,
            attachment: !!(transaction.attachmentUrl && allowCancelledSenderFields),
            // Provider isn't plumbed through to the FE, so this branch lights
            // up for any FIAT_ONRAMP. Bridge onramps with a deposit_instructions
            // payload take the `depositInstructions` branch above, leaving this
            // path for Manteca's ARS/BRL deposit info row.
            mantecaDepositInfo: !isPublic && isMantecaOnrampEntry(transaction) && transaction.status === 'pending',
            // Gate on whether CardPaymentRows would actually emit a sub-row;
            // otherwise an "all-data-absent" card spend leaves the slot
            // visible-but-empty (a stray divider in the details card).
            cardPayment: isCardPaymentEntry(transaction) && hasCardPaymentRowsContent(transaction),
        }
    }, [
        transaction,
        isPublic,
        surface,
        leadsWithTxId,
        isPendingBankRequest,
        isPeanutWalletToken,
        isSendLinkSenderCancelled,
        providerId,
        pixRows,
    ])

    const accountType = transaction?.bankAccountDetails?.type
    const accountCopyable = !isGuestBankClaim && !(isPublic && !!accountType && isPixAccountType(accountType))

    // Every activity kind gets a receipt once it is no longer waiting for an
    // interactive send/request action. An entry with a public receipt shares
    // its link; every other entry shares an authenticated PDF file.
    const meetsShareConditions = useMemo(
        () =>
            !!transaction &&
            !isPendingSentLink &&
            !isPendingRequester &&
            !isPendingRequestee &&
            // a verification deposit only confirms an account elsewhere: no
            // PDF, no share and no public link (TASK-23245)
            transaction.extraDataForDrawer?.depositKind !== 'verification' &&
            // the receipt of the later deposit already states this money
            transaction.extraDataForDrawer?.depositKind !== 'added_to_next_deposit' &&
            // no document affordance where the document cannot be fetched
            hasResolvableReceiptDocument(transaction),
        [transaction, isPendingSentLink, isPendingRequester, isPendingRequestee]
    )

    const shouldShowShareReceipt = !isPublic && meetsShareConditions

    const shouldShowDownloadPdf = useMemo(() => {
        if (!transaction) return false
        if (isPendingSentLink || isPendingRequester || isPendingRequestee) return false
        return isPublic ? hasPublicReceipt(transaction) : meetsShareConditions
    }, [transaction, isPublic, isPendingSentLink, isPendingRequester, isPendingRequestee, meetsShareConditions])

    const requestPotContributors = useMemo(() => {
        if (!transaction?.requestPotPayments) return []
        return getContributorsFromCharge(transaction.requestPotPayments)
    }, [transaction])

    const isQRPayment = transaction ? isQRPaymentTransaction(transaction) : false
    const isCardSpend = transaction ? isCardSpendTransaction(transaction) : false
    const formattedTotalAmountCollected = formatCurrency(transaction?.totalAmountCollected?.toString() ?? '0')

    return {
        isGuestBankClaim,
        isPendingBankRequest,
        isPeanutWalletToken,
        isPendingRequestee,
        isPendingRequester,
        isPendingSentLink,
        isQRPayment,
        isCardSpend,
        country,
        providerId,
        rowVisibilityConfig,
        leadsWithTxId,
        pixPayoutRows: pixRows,
        accountCopyable,
        shouldShowShareReceipt,
        shouldShowDownloadPdf,
        requestPotContributors,
        formattedTotalAmountCollected,
    }
}
