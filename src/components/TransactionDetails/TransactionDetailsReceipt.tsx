'use client'

import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import React from 'react'
import { twMerge } from '@/utils/tw'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { RequestBankTransferCard } from '@/features/deposit-accounts/components/RequestBankTransferCard'
import Card from '@/components/Global/Card'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import { getBankAccountCountryCode } from '@/constants/countryCurrencyMapping'
import { getAvatarUrl, getTransactionSign } from '@/utils/history.utils'
import { formatCurrency } from '@/utils/general.utils'
import { formatBankAmount } from '@/utils/currency'
import { ReceiptActions } from './ReceiptActions'
import { ReceiptDetailsCard } from './ReceiptDetailsCard'
import { getCancelDepositKind } from './provider-actions/cancel-deposit.utils'
import { TransactionDetailsHeaderCard } from './TransactionDetailsHeaderCard'
import { LocalRailNudge } from './provider-rows/LocalRailNudge'
import { CardUsdAbroadNotice } from './provider-rows/CardUsdAbroadNotice'
import { CardAdjustmentNotice } from './provider-rows/CardAdjustmentNotice'
import { PixPayCodeNotice } from '@/features/pix/components/PixPayCodeNotice'
import { pixReturnAdviceKey } from '@/features/pix/pixReturnReason'
import { PerkRewardReceipt } from './provider-receipts/PerkRewardReceipt'
import {
    hasUserProfile,
    hasUserProfileAvatar,
    isCardPaymentEntry,
    isPerkReward as isPerkRewardTransaction,
    isRewardPayback,
    isRequestEntry,
    isSendLinkEntry,
} from './transaction-predicates'
import { receiptHeadlineAmount, requestedInCurrency } from './transaction-details.utils'
import { type ReceiptSurface } from './transaction-types'
import { useReceiptViewModel } from './useReceiptViewModel'
import { PublicReceiptIssuer } from './PublicReceiptIssuer'
import { useChristmasThemeActive } from '@/features/seasonal/useChristmasThemeActive'
import { SeatedSantaEdge } from '@/features/seasonal/SeatedSantaEdge'

export const TransactionDetailsReceipt = ({
    transaction,
    onClose,
    isLoading,
    setIsLoading,
    contentRef,
    transactionAmount,
    className,
    setIsModalOpen,
    avatarUrl,
    isPublic = false,
    showPublicIssuer = false,
    isActive = true,
    isLinkLookupPending = false,
}: {
    transaction: TransactionDetails | null
    onClose?: () => void
    isLoading?: boolean
    setIsLoading?: (isLoading: boolean) => void
    contentRef?: React.RefObject<HTMLDivElement>
    transactionAmount?: string // dollarized amount of the transaction
    className?: HTMLDivElement['className']
    isModalOpen?: boolean
    setIsModalOpen?: (isModalOpen: boolean) => void
    avatarUrl?: string
    isPublic?: boolean
    showPublicIssuer?: boolean
    /** the drawer becomes inactive before its closing animation unmounts it. */
    isActive?: boolean
    /** the page has not read yet whether this device holds a sent link's password. */
    isLinkLookupPending?: boolean
}) => {
    const t = useAppTranslations('transaction')
    const tRequest = useAppTranslations('request')
    const tPixDeposit = useAppTranslations('pix.deposit')

    // Only the transaction details drawer passes setIsModalOpen: it keeps that
    // drawer open while a nested drawer is up, and vaul's NestedRoot throws
    // outside a drawer. Every other caller renders the receipt as a page. The
    // surface is derived from the setter rather than passed beside it, so the
    // two cannot disagree.
    const surface: ReceiptSurface = setIsModalOpen ? 'drawer' : 'page'

    // All derived row-visibility / status / share-receipt state lives in the
    // hook so this component stays focused on composition.
    const vm = useReceiptViewModel(transaction, { isPublic, surface })
    const { formattedTotalAmountCollected } = vm
    const christmasActive = useChristmasThemeActive()

    if (!transaction) return null

    let usdAmount: number | bigint = 0
    if (transactionAmount) {
        // if transactionAmount is provided as a string, parse it
        const parsed = parseFloat(transactionAmount.replace(/[\+\-\$,]/g, ''))
        usdAmount = isNaN(parsed) ? 0 : parsed
    } else if (transaction.amount !== undefined && transaction.amount !== null) {
        // fallback to transaction.amount
        usdAmount = transaction.amount
    } else if (transaction.currency?.amount) {
        // last fallback to currency amount
        const parsed = parseFloat(String(transaction.currency.amount))
        usdAmount = isNaN(parsed) ? 0 : parsed
    }

    // ensure we have a valid number for display
    const numericAmount = typeof usdAmount === 'bigint' ? Number(usdAmount) : usdAmount
    const safeAmount = isNaN(numericAmount) || numericAmount === null || numericAmount === undefined ? 0 : numericAmount
    // One rule for both this screen and the PDF — see receiptHeadlineAmount. A
    // pot used to lead with its goal here and with its collected total there,
    // so a $100 pot that collected $40 printed two different headlines.
    const headline = receiptHeadlineAmount(transaction, safeAmount, getTransactionSign(transaction))
    // a deposit with no credit of its own leads with the exact amount the bank
    // sent, unsigned (TASK-23245)
    const depositKind = transaction.extraDataForDrawer?.depositKind
    const depositAmountDisplay = depositKind ? transaction.extraDataForDrawer?.depositAmountDisplay : undefined
    const amountDisplay =
        depositAmountDisplay ??
        (headline.isCollectedTotal
            ? t('amountCollected', { amount: formattedTotalAmountCollected })
            : formatBankAmount(Math.abs(headline.amount), headline.currency))

    // '-' out, '+' in. Pots show a collected total, never a sign.
    const headSign = depositKind ? '' : headline.sign

    // Why a deposit went back: the one reason line under the Returned badge
    // (design.md status words). A reason code the API recognised gets our own
    // sentence. The provider's text is never shown: the API stores Bridge's
    // `refund.reason` joined with its undocumented `risk_rejection_reason`,
    // and marks the result "for support, not for display" (QA-08, 2026-09-24).
    const returnReasonCode = transaction.extraDataForDrawer?.returnReasonCode
    const pixAdviceKey = transaction.extraDataForDrawer?.isPix ? pixReturnAdviceKey(returnReasonCode) : undefined
    const returnReasonLine =
        transaction.actionLabelKey !== 'type.returnedToSender'
            ? undefined
            : pixAdviceKey
              ? // a Pix the provider gave back says what the deposit screen said: one sentence for both.
                // It speaks to the payer ("your CPF"), so a shared receipt keeps the general line.
                isPublic
                  ? t('returnedReason')
                  : tPixDeposit(pixAdviceKey)
              : returnReasonCode === 'third_party'
                ? t('returnedReasonThirdParty')
                : returnReasonCode === 'too_many_recent'
                  ? t('returnedReasonTooManyRecent')
                  : returnReasonCode === 'name_mismatch'
                    ? t('returnedReasonNameMismatch')
                    : t('returnedReason')
    const minimumAmountDisplay = transaction.extraDataForDrawer?.minimumAmountDisplay
    // a request asked in euros says so under its dollar headline
    const requestedAmountDisplay = requestedInCurrency(transaction)
    // A one-time bank deposit whose money has not arrived keeps the Pending badge (design.md: a money movement) and
    // gets its next step. The line names the cancel, so it shows only where More actions offers it (ReceiptActions).
    const awaitingTransferNote =
        transaction.extraDataForDrawer?.awaitingTransfer &&
        !isPublic &&
        setIsLoading &&
        onClose &&
        getCancelDepositKind(transaction, false) === 'bridge-onramp'
            ? t('awaitingTransferNote')
            : undefined
    const returnedLine =
        returnReasonLine && transaction.extraDataForDrawer?.returnReference
            ? t('returnedTiming', { reason: returnReasonLine })
            : returnReasonLine
    const statusNote =
        depositKind === 'verification'
            ? t('verificationDepositNote')
            : depositKind === 'below_minimum' && minimumAmountDisplay
              ? t('belowMinimumNote', { min: minimumAmountDisplay })
              : depositKind === 'added_to_next_deposit'
                ? t('addedToNextDepositNote')
                : (returnedLine ??
                  (requestedAmountDisplay
                      ? t('requestedInCurrency', { amount: requestedAmountDisplay })
                      : awaitingTransferNote))

    // QR + Share + Cancel block: pending, has a link, and either the sender of
    // a send-link OR the recipient of a request. Both gates route through the
    // kind-keyed predicates so adding a new flow only needs a predicate update.
    const shouldShowQrShare =
        transaction.status === 'pending' &&
        !!transaction.extraDataForDrawer?.link &&
        ((isSendLinkEntry(transaction) &&
            transaction.extraDataForDrawer.originalUserRole === EHistoryUserRole.SENDER) ||
            (isRequestEntry(transaction) &&
                transaction.extraDataForDrawer.originalUserRole === EHistoryUserRole.RECIPIENT))

    // the counterparty name links whenever the peer has a real profile. the
    // avatar links only when it visually represents that user; bank flags and
    // account icons stay inert.
    const isNameClickable = hasUserProfile(transaction)
    const isAvatarClickable = hasUserProfileAvatar(transaction)

    // Special rendering for PERK_REWARD type, and for a Rewards payback in the app: it carries no
    // perk data. Its public page keeps the common receipt, which names the issuer.
    const perkRewardData = transaction.extraDataForDrawer?.perkReward
    if (isPerkRewardTransaction(transaction) && (perkRewardData || (!isPublic && isRewardPayback(transaction)))) {
        return (
            <PerkRewardReceipt
                transaction={transaction}
                perkRewardData={perkRewardData}
                // a payback is money received, signed like the common receipt's head; a perk keeps its bare amount
                amountDisplay={isRewardPayback(transaction) ? `${headSign}${amountDisplay}` : amountDisplay}
                contentRef={contentRef}
                className={className}
                actions={
                    <ReceiptActions
                        transaction={transaction}
                        vm={vm}
                        isPublic={isPublic}
                        amountDisplay={amountDisplay}
                        shouldShowQrShare={shouldShowQrShare}
                        isLoading={isLoading}
                        setIsLoading={setIsLoading}
                        onClose={onClose}
                        setIsModalOpen={setIsModalOpen}
                    />
                }
            />
        )
    }

    // a failed, refunded or pending payment is no moment for a mascot. the credit that brings the
    // money back is itself completed, so its type is what says it is a refund
    const showSeatedSanta =
        christmasActive &&
        transaction.status === 'completed' &&
        transaction.extraDataForDrawer?.transactionCardType !== 'refund'

    return (
        // xl/24 between the receipt's main sections (approved layout); action
        // groups keep their own s/8 internally
        <div ref={contentRef} className={twMerge('flex flex-col gap-6', className)}>
            {showPublicIssuer && <PublicReceiptIssuer />}

            {/* head (board 17490:115877): centered bubble → type line → amount → badge */}
            <TransactionDetailsHeaderCard
                direction={transaction.direction}
                actionLabelKey={transaction.actionLabelKey}
                userName={transaction.userName}
                nameKey={transaction.nameKey}
                nameDetail={transaction.nameDetail}
                nameParams={transaction.nameParams}
                amountDisplay={amountDisplay}
                sign={headSign}
                initials={transaction.initials}
                status={transaction.status}
                isVerified={transaction.isVerified}
                isLinkTransaction={transaction.extraDataForDrawer?.isLinkTransaction}
                transactionType={transaction.extraDataForDrawer?.transactionCardType}
                refundOf={transaction.extraDataForDrawer?.refundOf}
                avatarUrl={avatarUrl ?? getAvatarUrl(transaction)}
                isPeanut={transaction.extraDataForDrawer?.isPeanutCharge}
                merchantLogo={
                    isCardPaymentEntry(transaction) ? transaction.extraDataForDrawer?.cardPayment?.merchantLogo : null
                }
                person={transaction.peer}
                isPeer={transaction.isPeerActuallyUser}
                haveSentMoneyToUser={transaction.haveSentMoneyToUser}
                isNameClickable={isNameClickable}
                isAvatarClickable={isAvatarClickable}
                isRequestPotTransaction={transaction.isRequestPotLink}
                showFullName={transaction.showFullName}
                fullName={transaction.fullName}
                countryCode={getBankAccountCountryCode(transaction.bankAccountDetails, transaction.currency?.code)}
                statusNote={statusNote}
                isVerificationDeposit={depositKind === 'verification'}
            />

            {/* Perk eligibility banner */}
            {transaction.extraDataForDrawer?.perk?.claimed && transaction.status !== 'pending' && (
                <Card position="solo" className="p-4">
                    <div className="flex items-center gap-3">
                        <IconBubble {...CONCEPT_ICONS.rewards} size="m" />
                        <div className="flex flex-col gap-1">
                            <span className="text-body-m-semibold text-foreground-primary">
                                {t('perkBanner.title')}
                            </span>
                            <span className="text-body-s text-foreground-secondary">
                                {(() => {
                                    const perk = transaction.extraDataForDrawer.perk
                                    const amount = perk.amountSponsored

                                    // Always show actual dollar amount — never percentage (misleading due to dynamic caps)
                                    if (amount !== undefined && amount !== null) {
                                        const formatted = formatCurrency(amount.toString())
                                        if (perk.isCapped && perk.campaignCapUsd) {
                                            return t('perkBanner.capped', { amount: formatted })
                                        }
                                        return t('perkBanner.received', { amount: formatted })
                                    }

                                    return t('perkBanner.generic')
                                })()}
                            </span>
                        </div>
                    </div>
                </Card>
            )}

            {/* the one receipt-style card (dates, conversion, fee, memo,
                provider rows, pot progress + contributors) */}
            <SeatedSantaEdge enabled={showSeatedSanta}>
                <ReceiptDetailsCard
                    transaction={transaction}
                    vm={vm}
                    shouldShowQrShare={shouldShowQrShare}
                    inDrawer={surface === 'drawer'}
                    isActive={isActive}
                    // extra top padding keeps santa's dangling feet clear of the first row; print resets it.
                    // the short-screen santa is smaller, so its feet need less
                    className={
                        showSeatedSanta ? 'pt-14 print:pt-0 [@media_screen_and_(max-height:740px)]:pt-10' : undefined
                    }
                />
            </SeatedSantaEdge>

            {/* What a payer is told to pay by bank transfer, for the requester
                of a pending request that accepts it. Only inside the drawer:
                the public receipt is not the requester's screen, and the
                details open in a nested drawer that needs a parent drawer. */}
            {!isPublic &&
                setIsModalOpen &&
                vm.isPendingRequester &&
                transaction.isRequestPotLink &&
                transaction.extraDataForDrawer?.bankInstructionsShared && (
                    <RequestBankTransferCard
                        requestId={transaction.id}
                        title={tRequest('paidByBank.rowLabel')}
                        nested
                        canShare
                        onOpenChange={setIsModalOpen}
                    />
                )}

            {/* A Pix deposit whose code can still be paid. Not gated on isPublic: the API sends the
                field to the owner only, so the field itself is the gate. */}
            <PixPayCodeNotice transaction={transaction} />

            {/* Over-capture explainer — the words for the Initial hold /
                Adjustment rows in the details card and the merchant-recourse
                path. First of the notices: it explains THIS receipt's numbers;
                the others nudge future behavior. */}
            {!isPublic && <CardAdjustmentNotice transaction={transaction} />}

            {/* Local-rail nudge — card spends in a country with a cheaper
                first-party rail (AR → QR, BR → Pix). Self-gates: renders
                nothing for other countries / non-card-spend transactions.
                Hidden on public receipts (same rule as the referral nudge). */}
            {!isPublic && <LocalRailNudge transaction={transaction} />}

            {/* DCC trap: a spend abroad billed in USD (the terminal's "pay in
                dollars?" option) gets a worse rate than paying local. Nudge the
                user to pick local currency next time. Suppressed in AR/BR where
                LocalRailNudge already fires. */}
            {!isPublic && <CardUsdAbroadNotice transaction={transaction} />}

            {/* CTA zone (board): the QR of a shareable pending link or request
                sits with the CTAs, not above the head, so ReceiptActions owns it. */}
            <ReceiptActions
                transaction={transaction}
                vm={vm}
                isPublic={isPublic}
                amountDisplay={amountDisplay}
                shouldShowQrShare={shouldShowQrShare}
                isLinkLookupPending={isLinkLookupPending}
                isLoading={isLoading}
                setIsLoading={setIsLoading}
                onClose={onClose}
                setIsModalOpen={setIsModalOpen}
            />
        </div>
    )
}
