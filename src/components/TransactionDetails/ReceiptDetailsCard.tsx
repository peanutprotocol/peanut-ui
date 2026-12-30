'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import Card from '@/components/Global/Card'
import { Icon } from '@/components/Global/Icons/Icon'
import { STAR_STRAIGHT_ICON } from '@/assets/icons'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { DataRowGroup } from '@/components/0_Bruddle/DataRowGroup'
import { ReceiptAttachmentRow } from './ReceiptAttachmentRow'
import { ReceiptTokenRows } from '@/components/TransactionDetails/ReceiptTokenRows'
import { receiptDataRowCardClassName } from '@/components/TransactionDetails/receipt-data-row-layout'
import { type ReceiptViewModel } from '@/components/TransactionDetails/useReceiptViewModel'
import { pixPayoutPayer } from '@/components/TransactionDetails/pix-payout-rows'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { useReceiptDateFormatter } from '@/components/TransactionDetails/useReceiptDateFormatter'
import {
    bankAccountLabelKey,
    getAccountCopyValue,
    isPixAccountType,
    receiptAccountIdentifier,
    receiptStatusDate,
    type BankAccountLabelKey,
    type ReceiptStatusDateKind,
} from './transaction-details.utils'
import {
    isReturnedDeposit,
    isSettledConversion,
    receiptConversionLine,
    receiptConvertedAmount,
    receiptExchangeRate,
    receiptDepositFee,
    receiptProviderFee,
} from './receipt-conversion.utils'
import { usesCompletedTimestampLabel } from './transaction-predicates'
import { CardPaymentRows } from './provider-rows/CardPaymentRows'
import { RewardsPaidBackRow } from './RewardsPaidBackRow'
import { MantecaDepositInfo } from './provider-rows/MantecaDepositInfo'
import { BridgeDepositInstructions } from './provider-rows/BridgeDepositInstructions'
import { EHistoryUserRole } from '@/hooks/useTransactionHistory'
import { getTransactionSign } from '@/utils/history.utils'
import { formatBankAmount } from '@/utils/currency'
import { formatPoints } from '@/utils/format.utils'
import { isCryptoAddress, printableAddress, shortenStringLong } from '@/utils/general.utils'
import { RequestPotProgressRow } from './provider-rows/RequestPotProgressRow'
import { RequestPotContributorRows } from './provider-rows/RequestPotContributorRows'
import { ProviderRow } from '@/components/Provider/ProviderRow'
import { twMerge } from '@/utils/tw'

// IBAN / CLABE are the standard scheme names — same in every locale.
const BANK_ACCOUNT_SCHEME_LABELS: Partial<Record<BankAccountLabelKey, string>> = {
    iban: 'IBAN',
    clabe: 'CLABE',
}

/**
 * The receipt's details card (DS 09, TX Details board 17490:115877 — "Always
 * use receipt style here"). One Card owns the layout: horizontal padding +
 * dashed dividers between rows via `divide-y`, so no row (or provider
 * sub-row) carries border logic of its own. Request pots also own their
 * progress bar and contributors list here, per the Activity/Request board.
 */
export function ReceiptDetailsCard({
    transaction,
    vm,
    shouldShowQrShare,
    inDrawer,
    isActive = true,
    className,
}: {
    transaction: TransactionDetails
    vm: ReceiptViewModel
    shouldShowQrShare: boolean
    /** the card sits in the details drawer, so the provider sheet stacks on top */
    inDrawer?: boolean
    isActive?: boolean
    className?: string
}) {
    const t = useAppTranslations('transaction')
    const tCommon = useTranslations('common')
    const tWithdraw = useTranslations('withdraw')
    const tPix = useTranslations('pix.withdraw')
    const tAccounts = useTranslations('setupRedesign.accounts')
    const router = useRouter()
    const formatDate = useReceiptDateFormatter()
    const { rowVisibilityConfig, isGuestBankClaim, isPeanutWalletToken, country, leadsWithTxId, pixPayoutRows } = vm

    const bankAccountLabel = (type: string) => {
        const key = bankAccountLabelKey(type)
        if (key === 'address') return t('rows.address')
        if (key === 'pixKey') return tWithdraw('pixKey.placeholder')
        if (key === 'account') return tAccounts('account')
        return BANK_ACCOUNT_SCHEME_LABELS[key] ?? t('rows.accountNumber')
    }

    const getCompletedLabel = () => {
        // Bank off-ramps / on-ramps / bank claims → "Completed" (lifecycle
        // milestone of a bank transfer, not a peer interaction).
        if (usesCompletedTimestampLabel(transaction)) return t('rows.completed')
        return transaction.extraDataForDrawer?.originalUserRole === EHistoryUserRole.SENDER
            ? t('rows.sent')
            : t('rows.received')
    }

    const statusDate = receiptStatusDate(transaction)
    const statusDateLabel = (kind: ReceiptStatusDateKind) => {
        if (kind === 'claimed') return t('rows.claimed')
        if (kind === 'cancelled') {
            // a verification deposit went back to the sender: Returned, not Cancelled
            return transaction.extraDataForDrawer?.depositKind === 'verification'
                ? t('returnedStatus')
                : t('rows.cancelled')
        }
        // a deposit the bank sent back is Returned everywhere on the receipt,
        // never Refunded (design.md status words)
        if (kind === 'refunded') {
            return transaction.actionLabelKey === 'type.returnedToSender' ? t('returnedStatus') : t('rows.refunded')
        }
        if (kind === 'closed') return t('rows.closedAt')
        return getCompletedLabel()
    }

    const convertedAmount = receiptConvertedAmount(transaction)
    const exchangeRate = receiptExchangeRate(transaction)
    // Avenia: the flat fee as its own row beside the rate, the variable fees inside it (TASK-24967)
    const providerFee = receiptProviderFee(transaction)
    const depositFee = receiptDepositFee(transaction)

    const feeDisplay = transaction.fee !== undefined ? formatBankAmount(transaction.fee, 'USD') : 'N/A'
    const rewardsPaidBack = transaction.extraDataForDrawer?.rewardsPaidBack
    const pixPayer = pixPayoutRows?.from ? pixPayoutPayer(vm.providerId) : null
    const fromMoreInfoText = pixPayer
        ? t('rows.pixPayerNote', {
              legalName: pixPayer.legalName,
              taxId: pixPayer.taxId,
              bank: pixPayer.bank,
          })
        : undefined
    const providerRow = rowVisibilityConfig.provider && vm.providerId && (
        <ProviderRow
            providerId={vm.providerId}
            label={vm.providerId === 'third-national' ? 'cardProvider' : 'provider'}
            nested={inDrawer}
        />
    )

    const txIdRow = rowVisibilityConfig.txId && transaction.txHash && (
        /* the `typeof value === 'string'` gate in DataRow keeps the
           copy glyph off the explorer-link branch. */
        <DataRow
            label={t('rows.txId')}
            value={
                transaction.explorerUrl ? (
                    <Link
                        href={transaction.explorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        // the pseudo-element extends the 20px line into the row's padding: a 44px hit area
                        className="relative flex max-w-full min-w-0 items-center gap-2 after:absolute after:inset-x-0 after:-inset-y-3 hover:underline"
                    >
                        <span className="min-w-0 truncate">{shortenStringLong(transaction.txHash)}</span>
                        <Icon name="external-link" size={14} className="shrink-0" />
                    </Link>
                ) : (
                    shortenStringLong(transaction.txHash)
                )
            }
            allowCopy
            copyValue={transaction.txHash}
        />
    )

    return (
        <Card position={shouldShowQrShare ? 'top' : 'solo'} className={twMerge(receiptDataRowCardClassName, className)}>
            {/* request pot: progress and contributors first (Activity/Request board) */}
            <DataRowGroup className={vm.requestPotContributors.length === 0 ? 'border-b-0' : undefined}>
                {transaction.isRequestPotLink && <RequestPotProgressRow transaction={transaction} />}
                {vm.requestPotContributors.length > 0 && <RequestPotContributorRows vm={vm} />}
            </DataRowGroup>

            {/* who: the counterparty and the account */}
            <DataRowGroup>
                {leadsWithTxId && txIdRow}

                {/* plain text: the payer's bank wrote it */}
                {rowVisibilityConfig.from && (
                    <DataRow
                        label={t('rows.from')}
                        moreInfoText={fromMoreInfoText}
                        moreInfoTestId={fromMoreInfoText ? 'pix-payer-info' : undefined}
                        value={
                            pixPayoutRows?.from ??
                            transaction.extraDataForDrawer?.payerName ??
                            t('rows.fromNameNotProvided')
                        }
                    />
                )}

                {rowVisibilityConfig.to &&
                    (pixPayoutRows?.to ? (
                        <DataRow label={t('rows.to')} value={pixPayoutRows.to} />
                    ) : (
                        /* printableAddress shortens Solana/Tron/EVM and passes
                           usernames through — no viem isAddress pre-guard, which
                           is EVM-only and let 44-char Solana counterparties
                           render full-length. copy keeps the full raw value. */
                        <DataRow
                            label={t('rows.to')}
                            value={printableAddress(transaction.userName)}
                            valueClassName={isCryptoAddress(transaction.userName) ? 'font-mono' : undefined}
                            allowCopy
                            copyValue={transaction.userName}
                        />
                    ))}

                {rowVisibilityConfig.mantecaDepositInfo && (
                    <MantecaDepositInfo transaction={transaction} country={country} />
                )}

                {rowVisibilityConfig.bankAccountDetails && transaction.bankAccountDetails && (
                    /* copy yields the FULL identifier — masking is for visual
                       privacy only; the user owns the account and may need to
                       paste it elsewhere. */
                    <DataRow
                        label={bankAccountLabel(transaction.bankAccountDetails!.type)}
                        value={
                            isGuestBankClaim
                                ? transaction.bankAccountDetails.identifier
                                : receiptAccountIdentifier(
                                      transaction.bankAccountDetails.identifier,
                                      transaction.bankAccountDetails.type
                                  )
                        }
                        allowCopy={vm.accountCopyable}
                        // a Pix key prints whole: a random key is 36 characters
                        wrapValue={isPixAccountType(transaction.bankAccountDetails.type)}
                        copyValue={getAccountCopyValue(
                            transaction.bankAccountDetails.identifier,
                            transaction.bankAccountDetails.type
                        )}
                    />
                )}

                {rowVisibilityConfig.bank && <DataRow label={t('rows.bank')} value={pixPayoutRows?.bank} />}

                {rowVisibilityConfig.cardPayment && <CardPaymentRows transaction={transaction} group="who" />}
            </DataRowGroup>

            {/* money: amounts, rates and fees; the provider closes the group */}
            <DataRowGroup>
                {rowVisibilityConfig.tokenAndNetwork && (
                    <ReceiptTokenRows transaction={transaction} isPeanutWalletToken={isPeanutWalletToken} />
                )}

                {/* One conversion, one row (board: "Estimate conversion ≈ BRL
                    15.00"). Settled, it reads as what happened, with the rate on a
                    second line; pending, it stays an estimate. */}
                {rowVisibilityConfig.conversion &&
                    convertedAmount &&
                    (isSettledConversion(transaction) ? (
                        <DataRow
                            label={isReturnedDeposit(transaction) ? tCommon('exchangeRate') : t('rows.converted')}
                            value={
                                <span className="flex flex-col items-end">
                                    <span>{receiptConversionLine(transaction, getTransactionSign(transaction))}</span>
                                    {exchangeRate && (
                                        <span className="text-body-s text-foreground-secondary">{exchangeRate}</span>
                                    )}
                                </span>
                            }
                        />
                    ) : (
                        <DataRow label={t('rows.estimateConversion')} value={`≈ ${convertedAmount}`} />
                    ))}

                {rowVisibilityConfig.exchangeRate && exchangeRate && (
                    <DataRow label={tCommon('exchangeRate')} value={exchangeRate} />
                )}

                {providerFee && <DataRow label={tPix('fee')} value={providerFee} />}

                {depositFee && <DataRow label={tCommon('peanutFee')} value={depositFee} />}

                {rowVisibilityConfig.networkFee && transaction.networkFeeDetails && (
                    <DataRow
                        label={t('rows.networkFee')}
                        value={
                            transaction.networkFeeDetails.state === 'charged'
                                ? transaction.networkFeeDetails.amountDisplay
                                : transaction.networkFeeDetails.state === 'pending'
                                  ? // the quote, as an estimate, until the fee settles
                                    transaction.networkFeeDetails.amountDisplay
                                      ? `≈ ${transaction.networkFeeDetails.amountDisplay}`
                                      : tCommon('pending')
                                  : tCommon('sponsoredByPeanut')
                        }
                    />
                )}

                {rowVisibilityConfig.recipientReceives && (
                    <DataRow
                        label={t('rows.recipientReceives')}
                        value={formatBankAmount(transaction.recipientReceivesUsd as number, 'USD')}
                    />
                )}

                {rowVisibilityConfig.bankReceives && (
                    <DataRow
                        label={t('rows.bankReceives')}
                        value={formatBankAmount(transaction.payoutReceivedUsd as number, 'USD')}
                    />
                )}

                {rowVisibilityConfig.fee && <DataRow label={t('rows.fee')} value={feeDisplay} />}

                {rowVisibilityConfig.bankReceives && (
                    <DataRow label={t('rows.total')} value={formatBankAmount(String(transaction.amount), 'USD')} />
                )}

                {rowVisibilityConfig.peanutFee && (
                    <DataRow label={tCommon('peanutFee')} value={tCommon('sponsoredByPeanut')} />
                )}

                {rowVisibilityConfig.cardPayment && <CardPaymentRows transaction={transaction} group="money" />}

                {providerRow}
            </DataRowGroup>

            {/* trace: dates, ids and status notes */}
            <DataRowGroup>
                {rowVisibilityConfig.createdAt && (
                    <DataRow
                        label={t('rows.created')}
                        value={formatDate(transaction.createdAt ? new Date(transaction.createdAt) : undefined)}
                    />
                )}

                {rowVisibilityConfig.statusDate && statusDate && (
                    <DataRow label={statusDateLabel(statusDate.kind)} value={formatDate(statusDate.date)} />
                )}

                {!leadsWithTxId && txIdRow}

                {rowVisibilityConfig.cardPayment && <CardPaymentRows transaction={transaction} group="trace" />}

                {/* The reference that left our systems with the payout. */}
                {rowVisibilityConfig.paymentReference && (
                    <DataRow
                        label={t('rows.paymentReference')}
                        value={transaction.extraDataForDrawer!.paymentReference}
                        allowCopy
                        copyValue={transaction.extraDataForDrawer!.paymentReference}
                    />
                )}

                {/* whole: the sender's bank finds the returned deposit by it */}
                {rowVisibilityConfig.returnReference && (
                    <DataRow
                        label={t('rows.returnReference')}
                        value={transaction.extraDataForDrawer!.returnReference}
                        allowCopy
                        wrapValue
                    />
                )}

                {/* whole: the payee's bank finds the payment by it */}
                {rowVisibilityConfig.pixTransactionId && pixPayoutRows?.endToEndId && (
                    <DataRow label={t('rows.pixTransactionId')} value={pixPayoutRows.endToEndId} allowCopy wrapValue />
                )}

                {/* plain text: a third party typed it */}
                {rowVisibilityConfig.senderReference && (
                    <DataRow
                        label={t('rows.senderNote')}
                        value={transaction.extraDataForDrawer!.senderReference}
                        allowCopy
                        copyValue={transaction.extraDataForDrawer!.senderReference}
                    />
                )}
            </DataRowGroup>

            {/* other */}
            <DataRowGroup>
                {rowVisibilityConfig.points && transaction.points && (
                    <DataRow
                        label={t('rows.pointsEarned')}
                        value={
                            // board 17835:84517: "+11" then the star, right-aligned
                            <div className="flex items-center gap-1">
                                <span>+{formatPoints(transaction.points)}</span>
                                <Image src={STAR_STRAIGHT_ICON} alt="star" width={14} height={14} />
                            </div>
                        }
                        onClick={() => router.push('/badges')}
                    />
                )}

                {/* what Rewards paid back, one row under the points (Konrad's review, 8 Dec 2026) */}
                {rewardsPaidBack && <RewardsPaidBackRow paidBack={rewardsPaidBack} />}

                {rowVisibilityConfig.comment && (
                    <DataRow
                        label={tCommon('comment')}
                        value={transaction.memoKey ? t(transaction.memoKey) : transaction.memo}
                    />
                )}

                {rowVisibilityConfig.attachment && transaction.attachmentUrl && (
                    <ReceiptAttachmentRow url={transaction.attachmentUrl} isActive={isActive} />
                )}
            </DataRowGroup>

            {/* Onramp deposit instructions for bridge_onramp transactions, last */}
            <DataRowGroup>
                {rowVisibilityConfig.depositInstructions && <BridgeDepositInstructions transaction={transaction} />}
            </DataRowGroup>
        </Card>
    )
}
