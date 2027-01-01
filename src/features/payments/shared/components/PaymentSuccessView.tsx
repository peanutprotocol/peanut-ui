'use client'
import { useAppOrigin } from '@/hooks/useAppOrigin'

/**
 * shared success view for all payment flows
 *
 * displays:
 * - success animation with peanut mascot
 * - amount sent and recipient name
 * - optional message/attachment
 * - points earned (with confetti)
 * - receipt drawer for transaction details
 *
 * used by: send, contribute-pot, semantic-request, withdraw flows
 */

import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import AddressLink from '@/components/Global/AddressLink'
import Card from '@/components/Global/Card'
import CreateAccountButton from '@/components/Global/CreateAccountButton'
import NavHeader from '@/components/Global/NavHeader'
import { SoundPlayer } from '@/components/Global/SoundPlayer'
import { SuccessHaptic } from '@/components/Global/SuccessHaptic'
import Badge, { STATUS_LABEL_KEYS, type IconStatusType } from '@/components/Global/Badges/Badge'
import { TransactionDetailsDrawer } from '@/components/TransactionDetails/TransactionDetailsDrawer'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { useTokenChainIcons } from '@/hooks/useTokenChainIcons'
import { useTransactionDetailsDrawer } from '@/hooks/useTransactionDetailsDrawer'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import { type RecipientType } from '@/lib/url-parser/types/payment'
import { personFrom } from '@/lib/person/person'
import type { Person } from '@/lib/person/person.types'
import { useAuth } from '@/context/authContext'
import type { TRequestChargeResponse, PaymentCreationResponse } from '@/services/services.types'
import { getInitialsFromName } from '@/utils/general.utils'
import { formatBankAmount } from '@/utils/currency'
import { resolveRecipientDisplay } from '@/utils/recipient-display'
import { isDemoMode } from '@/utils/demo'
import { recordDemoTransaction } from '@/utils/demo-transactions'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useFlowExit } from '@/features/payments/shared/hooks/useFlowExit'
import { type ReactNode, useEffect, useMemo, useRef } from 'react'
import { usePointsConfetti } from '@/hooks/usePointsConfetti'
import { useAppReviewNudge } from '@/hooks/useAppReviewNudge'
import PeanutMascot from '@/components/Global/PeanutMascot'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import PointsCard from '@/components/Common/PointsCard'
import { TRANSACTIONS } from '@/constants/query.consts'
import type { ParsedURL } from '@/lib/url-parser/types/payment'
import { payLinkUrl } from '@/utils/url.utils'
import { ProviderFinePrint } from '@/components/Provider/ProviderFinePrint'
import type { ProviderId } from '@/types/provider.types'
import {
    receiptKindForCharge,
    receiptStatusForCharge,
    settledReceiptFields,
    sponsoredNetworkFee,
} from '@/features/payments/shared/utils/charge-receipt.utils'
import { useHistoryEntry } from '@/hooks/useHistoryEntry'
import { withPublicReceipt } from '@/utils/history.utils'
import { pendingNetworkFee } from '@/components/TransactionDetails/network-fee.utils'
import { getShakeClass } from '@/utils/perk.utils'
import type { PaidReward } from '@/features/payments/flows/qr-pay/paidReward'
import { usePerkHoldToClaim } from '@/features/payments/flows/qr-pay/usePerkHoldToClaim'
import { PaidRewardCard } from '@/features/payments/shared/components/PaidRewardCard'
import { HoldToClaimButton } from '@/features/payments/shared/components/HoldToClaimButton'

type DirectSuccessViewProps = {
    /** The Peanut user who got the money (TASK-23756). Absent or null: the charge names them, if anyone. */
    recipient?: Person | null
    amount?: string
    message?: string | ReactNode
    recipientType?: RecipientType
    type?: 'SEND' | 'REQUEST' | 'DEPOSIT'
    headerTitle?: string
    currencyAmount?: string
    /** A second amount under the headline, already formatted: the other currency of a conversion. */
    secondaryAmount?: string
    isExternalWalletFlow?: boolean
    /**
     * The charge was paid from an external wallet, which paid its own gas:
     * the receipt states no network fee for it.
     */
    isExternalWalletPayment?: boolean
    isWithdrawFlow?: boolean
    /**
     * A cross-chain withdrawal's quoted fee (USD), the number the confirm
     * screen showed: the receipt reads it as an estimate until the charge's
     * history entry states the settled fee.
     */
    quotedNetworkFeeUsd?: number
    /**
     * A withdraw the user reached through the send flow. Narrow on purpose: it
     * only reframes the title. `isWithdrawFlow` still governs layout (it
     * suppresses the recipient render and picks the "to" prefix), both of which
     * remain correct for a send to an address.
     */
    isFromSendFlow?: boolean
    redirectTo?: string
    onComplete?: () => void
    points?: number
    // props to receive data directly instead of from redux
    chargeDetails?: TRequestChargeResponse | null
    paymentDetails?: PaymentCreationResponse | null
    parsedPaymentData?: ParsedURL | null
    usdAmount?: string
    // optional pre-built transaction details (e.g. for deposit receipts where chargeDetails doesn't exist)
    transactionDetails?: TransactionDetails | null
    /** The provider that moved the money; named in the fine print under the card. */
    providerId?: ProviderId
    /**
     * Explicit evidence from the flow, for example a read-back after an
     * external-wallet payment. A newly recorded charge can still be in flight.
     */
    receiptStatus?: IconStatusType
    /** A bank payout has an OFFRAMP intent, even though it is not a payment charge. */
    bankIntentId?: string
    /**
     * The QR reward the payment earned (a Pix send to another person's key earns Manteca's key-send
     * reward): the same card and hold-to-claim as the QR payment's success. Absent for every other flow.
     */
    paidReward?: PaidReward | null
    /** The hold revealed the reward. */
    onRewardClaimed?: () => void
}

const NO_REWARD_CLAIM = () => {}

const PaymentSuccessView = ({
    recipient,
    amount,
    message,
    recipientType,
    type,
    headerTitle,
    currencyAmount,
    secondaryAmount,
    isExternalWalletFlow,
    isExternalWalletPayment,
    isWithdrawFlow,
    quotedNetworkFeeUsd,
    isFromSendFlow,
    redirectTo = '/home',
    onComplete,
    points,
    chargeDetails,
    paymentDetails,
    parsedPaymentData,
    usdAmount,
    transactionDetails: transactionDetailsProp,
    providerId,
    receiptStatus: suppliedStatus,
    bankIntentId,
    paidReward = null,
    onRewardClaimed = NO_REWARD_CLAIM,
}: DirectSuccessViewProps) => {
    const router = useRouter()
    const origin = useAppOrigin()
    const t = useTranslations('payment')
    const { isTransactionSelected, openTransactionDetails, closeTransactionDetails } = useTransactionDetailsDrawer()
    const { user: authUser } = useAuth()
    const queryClient = useQueryClient()

    const { tokenIconUrl, chainIconUrl, resolvedChainName, resolvedTokenSymbol } = useTokenChainIcons({
        chainId: chargeDetails?.chainId,
        tokenSymbol: chargeDetails?.tokenSymbol,
        tokenAddress: chargeDetails?.tokenAddress,
    })

    const recipientName = useMemo(() => {
        if (recipient) {
            return recipient.displayName
        }
        if (parsedPaymentData?.recipient?.identifier) {
            return parsedPaymentData.recipient.identifier
        }
        return resolveRecipientDisplay({
            user: chargeDetails?.requestLink?.recipientAccount?.user,
            address: chargeDetails?.requestLink?.recipientAddress || '',
        }).displayName
    }, [recipient, parsedPaymentData, chargeDetails])

    const hasAmount = Boolean(currencyAmount || usdAmount || amount != null || chargeDetails?.tokenAmount != null)
    const amountValue = useMemo(() => {
        return amount ?? chargeDetails?.tokenAmount ?? '0'
    }, [amount, chargeDetails])

    // always show values in USD – never in tokens
    const displayAmount = useMemo(() => {
        // 1. explicit currency amount
        if (currencyAmount) return currencyAmount

        // 2. usdAmount - comes from charge response
        if (usdAmount) return formatBankAmount(usdAmount, 'USD')

        // 3. fallback: we only know the raw amount which is USD
        return formatBankAmount(amountValue, 'USD')
    }, [amountValue, currencyAmount, usdAmount])

    // recordPayment can be optimistic, including while the bridge still owes
    // delivery. A recovered charge can already be final. Otherwise history
    // supplies the proof. The demo has no backend to read.
    const receiptStatus =
        suppliedStatus ??
        (chargeDetails === undefined || isDemoMode()
            ? 'completed'
            : paymentDetails
              ? 'processing'
              : (receiptStatusForCharge(chargeDetails) ?? 'processing'))

    // construct transaction details for the drawer
    const transactionForDrawer: TransactionDetails | null = useMemo(() => {
        if (!chargeDetails) return null

        const peanutFeeDisplayValue = '$0' // peanut doesn't charge fees yet

        const recipientIdentifier = recipient?.username || parsedPaymentData?.recipient?.identifier
        const receiptLink = recipientIdentifier
            ? payLinkUrl(`/${recipientIdentifier}?chargeId=${chargeDetails.uuid}`, origin)
            : undefined

        let details: Partial<TransactionDetails> = {
            // The receipt page and its PDF twin resolve a charge through
            // GET /history/:id, which matches `transaction_intents.id` (the
            // charge uuid) AND the intent kind. A tx hash, or the wrong kind,
            // 404s ("receipt PDF unavailable"). This id is also the `?tx=<id>`
            // drawer-selection key; the on-chain hash still renders from
            // `txHash` below.
            id: chargeDetails.uuid,
            txHash: paymentDetails?.payerTransactionHash,
            status: receiptStatus,
            amount: parseFloat(amountValue),
            createdAt: new Date(paymentDetails?.createdAt ?? chargeDetails.createdAt),
            completedAt: receiptStatus === 'completed' ? new Date() : undefined,
            tokenSymbol: chargeDetails.tokenSymbol,
            direction: 'send', // only showing receipt for send txns
            initials: getInitialsFromName(recipientName),
            extraDataForDrawer: {
                isLinkTransaction: false,
                originalType: 'TRANSACTION_INTENT',
                originalUserRole: EHistoryUserRole.SENDER,
                kind: receiptKindForCharge(chargeDetails),
                link: receiptLink,
            },
            // external-wallet withdrawals have no username/identifier — fall back to
            // the recipient address so the receipt never renders "Sent to undefined"
            userName:
                recipient?.username ||
                parsedPaymentData?.recipient?.identifier ||
                chargeDetails.requestLink?.recipientAddress ||
                recipientName,
            sourceView: 'status',
            memo: chargeDetails.requestLink?.reference || undefined,
            attachmentUrl: chargeDetails.requestLink?.attachmentUrl || undefined,
            tokenDisplayDetails: {
                tokenSymbol: resolvedTokenSymbol || chargeDetails.tokenSymbol,
                chainName: resolvedChainName,
                tokenIconUrl: tokenIconUrl,
                chainIconUrl: chainIconUrl,
            },
            // Until the history entry loads: a withdrawal's network fee is not
            // known yet; any other charge states the sponsored row only when it
            // is a same-chain Peanut-wallet payment (sponsoredNetworkFee).
            networkFeeDetails: isWithdrawFlow
                ? pendingNetworkFee(quotedNetworkFeeUsd)
                : sponsoredNetworkFee(chargeDetails, !!isExternalWalletPayment),
            peanutFeeDetails: {
                amountDisplay: peanutFeeDisplayValue,
            },
            currency: usdAmount ? { amount: usdAmount, code: 'USD' } : undefined,
            // The recipient we were handed, or the one the charge names.
            peer: recipient ?? personFrom(chargeDetails.requestLink?.recipientAccount?.user),
        }

        return details as TransactionDetails
    }, [
        chargeDetails,
        amountValue,
        recipientName,
        parsedPaymentData,
        recipient,
        tokenIconUrl,
        chainIconUrl,
        resolvedChainName,
        resolvedTokenSymbol,
        paymentDetails,
        origin,
        usdAmount,
        receiptStatus,
        isWithdrawFlow,
        isExternalWalletPayment,
        quotedNetworkFeeUsd,
    ])

    // The charge's history entry: the backend's own amount, status and network
    // fee, polled while a withdrawal's fee settles. A guest cannot read it (the
    // API answers 404 by design), and demo mode has no backend.
    const { data: historyEntry } = useHistoryEntry(
        chargeDetails?.uuid ?? bankIntentId,
        chargeDetails ? receiptKindForCharge(chargeDetails) : bankIntentId ? 'OFFRAMP' : undefined,
        {
            enabled:
                !!authUser?.user.userId &&
                !isDemoMode() &&
                !transactionDetailsProp &&
                !!(chargeDetails || bankIntentId),
            retry: false,
            // The receipt can open before the indexer answers. The history hook
            // bounds failed first reads. Once found, keep its usual settlement cadence.
            pollMs: receiptStatus === 'processing' ? (entry) => (entry ? undefined : 3000) : undefined,
        }
    )

    const historyFields = useMemo(() => {
        if (!historyEntry) return
        const fields = settledReceiptFields(historyEntry)
        // A mined payment or a recovered payout can beat its history projection.
        // Do not replay success when the row catches up. A refund or failure still wins.
        if (receiptStatus === 'completed' && (fields.status === 'pending' || fields.status === 'processing')) return
        return fields
    }, [historyEntry, receiptStatus])

    // the one transaction this view's receipt drawer shows — the drawer opens
    // when the url's `?tx=` matches its id (see useTransactionDetailsDrawer).
    // The entry's facts go over the receipt the flow built, never replace it:
    // the flow's receipt keeps the comment and the attachment. The entry also
    // says whether the receipt has a public link to share.
    const receiptTransaction = useMemo(() => {
        if (transactionDetailsProp) return transactionDetailsProp
        if (!transactionForDrawer || !historyEntry) return transactionForDrawer
        return withPublicReceipt({ ...transactionForDrawer, ...historyFields }, historyEntry)
    }, [transactionDetailsProp, transactionForDrawer, historyEntry, historyFields])

    const common = useTranslations('common')
    const status = receiptTransaction?.status ?? historyFields?.status ?? receiptStatus
    const confirmed = type !== 'REQUEST' && status === 'completed'
    const showStatus = type !== 'REQUEST' && !confirmed
    const pointsDivRef = useRef<HTMLDivElement>(null)
    usePointsConfetti(confirmed ? points : undefined, pointsDivRef)
    // The reward's rules are the QR success's: offered (reserved, not a failed payout), then revealed by
    // the hold or read as claimed. While offered it takes the points card's place; while it waits for
    // its hold, the hold is the only CTA.
    const { rewardOffered, perkClaimed, holdProgress, isShaking, shakeIntensity, startHold, cancelHold } =
        usePerkHoldToClaim(confirmed ? paidReward : null, onRewardClaimed)
    const rewardRevealed = rewardOffered && (perkClaimed || !!paidReward?.perk?.claimed)
    const rewardClaimable = rewardOffered && !rewardRevealed

    useEffect(() => {
        if (points && confirmed) {
            posthog.capture(ANALYTICS_EVENTS.POINTS_EARNED, {
                points,
                flow_type: isWithdrawFlow ? 'withdraw' : type?.toLowerCase(),
                acquisition_source: authUser?.invitedBy ? 'referred' : 'organic',
            })
        }
    }, [confirmed, points, isWithdrawFlow, type, authUser?.invitedBy])

    useEffect(() => {
        // demo: log this send so it shows up in Activity (no backend to fetch it from).
        if (isDemoMode() && (type === 'SEND' || isWithdrawFlow)) {
            const txHash = paymentDetails?.payerTransactionHash
            if (txHash) {
                recordDemoTransaction({
                    amount: String(amountValue),
                    recipientName,
                    recipientUsername: recipient?.username,
                    recipientAddress: chargeDetails?.requestLink?.recipientAddress,
                    txHash,
                    createdAt: paymentDetails?.createdAt ?? chargeDetails?.createdAt,
                    memo: chargeDetails?.requestLink?.reference || undefined,
                })
            }
        }
        // invalidate queries to refetch history
        queryClient?.invalidateQueries({ queryKey: [TRANSACTIONS] })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [queryClient])

    // Rewinds to the destination past every entry the flow pushed, or replaces
    // this page with it; a replace still kept the flow's earlier entries.
    const handleDone = useFlowExit(redirectTo, onComplete)

    const getTitle = () => {
        if (isExternalWalletFlow) return t('success.addedExternal')
        if (isWithdrawFlow) return isFromSendFlow ? t('success.justSent') : t('success.withdrew')
        if (type === 'SEND') return t('success.sent')
        if (type === 'REQUEST') return t('success.requested')
        if (type === 'DEPOSIT') return t('success.added')
        return undefined
    }

    // type REQUEST is the "request created" screen — a link made, not money moved
    useAppReviewNudge(authUser?.user.userId, 'payment_completed', confirmed)

    return (
        <PageStack className={getShakeClass(isShaking, shakeIntensity)}>
            {confirmed && (
                <>
                    <SoundPlayer sound="success" />
                    <SuccessHaptic />
                </>
            )}
            {(type === 'SEND' || type === 'DEPOSIT') && (
                <NavHeader icon="cancel" title={headerTitle} onPrev={handleDone} />
            )}
            <PageStack.Center className="relative z-10 gap-4">
                {/* the card is the first child, so this box ends at the card's top edge. clipping
                    there keeps the legs hidden: the lottie art fills more of its box than the old
                    raster did, and a short card no longer covers the lower half */}
                {!showStatus && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-full -z-10 h-32 overflow-hidden">
                        <PeanutMascot
                            pose="cheering"
                            alt="Peanut Mascot"
                            className="absolute top-0 left-1/2 h-60 w-auto -translate-x-1/2"
                        />
                    </div>
                )}
                <Card className="flex items-center gap-3 p-4">
                    <div className="flex size-12 shrink-0 items-center justify-center">
                        {showStatus ? (
                            <Badge status={status} type="icon" />
                        ) : (
                            <IconBubble className={confirmed ? 'app-success' : undefined} icon="check" color="green" />
                        )}
                    </div>

                    <div className="space-y-1">
                        <h1 className="text-body-s text-foreground-secondary">
                            {showStatus ? common(STATUS_LABEL_KEYS[status]) : getTitle()}
                            {!showStatus &&
                                !isExternalWalletFlow &&
                                !isWithdrawFlow &&
                                type !== 'DEPOSIT' &&
                                (recipientType !== 'USERNAME' ? (
                                    // inline: keeps the tap-to-pay-again navigation (open problem
                                    // cant-tap-name-to-open-profile) without LinkButton's 44px
                                    // hit area bleeding into the amount line below
                                    <AddressLink
                                        inline
                                        className="text-body-s text-foreground-secondary no-underline"
                                        address={recipientName}
                                    />
                                ) : (
                                    recipientName
                                ))}
                        </h1>
                        {hasAmount && <h2 className="text-heading-s">{displayAmount}</h2>}
                        {secondaryAmount && <p className="text-body-s text-foreground-secondary">{secondaryAmount}</p>}
                        {message && (
                            <p className="text-body-s text-foreground-secondary">
                                {isWithdrawFlow ? t('success.toPrefix') : t('success.forPrefix')} {message}
                            </p>
                        )}
                    </div>
                </Card>

                {rewardOffered ? (
                    <PaidRewardCard reward={paidReward} revealed={rewardRevealed} cardRef={pointsDivRef} />
                ) : (
                    confirmed && points && <PointsCard points={points} pointsDivRef={pointsDivRef} />
                )}

                <div className="flex w-full flex-col gap-4">
                    {rewardClaimable ? (
                        <HoldToClaimButton holdProgress={holdProgress} startHold={startHold} cancelHold={cancelHold} />
                    ) : !!authUser?.user.userId ? (
                        <Button onClick={handleDone} shadowSize="4">
                            {t('success.backToHome')}
                        </Button>
                    ) : (
                        <CreateAccountButton onClick={() => router.push('/setup')} />
                    )}
                    {!isExternalWalletFlow && receiptTransaction && !rewardClaimable && (
                        <Button
                            variant="secondary"
                            shadowSize="4"
                            onClick={() => {
                                if (receiptTransaction) {
                                    openTransactionDetails(receiptTransaction)
                                }
                            }}
                        >
                            {t('success.seeReceipt')}
                        </Button>
                    )}
                    {/* fine print sits under the CTAs, never above them */}
                    {providerId && <ProviderFinePrint providerId={providerId} />}
                </div>
            </PageStack.Center>

            {/* Transaction Details Drawer */}
            <TransactionDetailsDrawer
                isOpen={isTransactionSelected(receiptTransaction?.id)}
                onClose={closeTransactionDetails}
                transaction={receiptTransaction}
            />
        </PageStack>
    )
}
export default PaymentSuccessView
