'use client'

import { useHydrationSnapshot } from '@/utils/native-platform'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Callout } from '@/components/0_Bruddle/Callout'
import { ALL_COUNTRIES_ALPHA3_TO_ALPHA2 } from '@/components/AddMoney/consts'
import Card from '@/components/Global/Card'
import NavHeader from '@/components/Global/NavHeader'
import PeanutActionDetailsCard from '@/components/Global/PeanutActionDetailsCard'
import { PaymentInfoRow } from '@/components/Payment/PaymentInfoRow'
import { type IBankAccountDetails } from '@/components/AddWithdraw/DynamicBankAccountForm'
import { useMemo } from 'react'
import { type ClaimLinkData } from '@/services/sendLinks'
import { formatUnits } from 'viem'
import ExchangeRate from '@/components/ExchangeRate'
import { currencyToAccountType, getOfframpConfigFromAccount } from '@/utils/bridge.utils'
import { useTranslations } from 'next-intl'
import { formatBankAmount } from '@/utils/currency'
import type { UsdPayoutFeeQuote } from '@/services/usd-payout-rail-fees'
import { UpdatedTermsLine } from '@/features/withdraw/components/UpdatedTermsLine'

interface ConfirmBankClaimViewProps {
    onConfirm: () => void
    onBack: () => void
    /** Set when a retry cannot help: the button under the error leads here instead of Retry. */
    onOtherMethod?: () => void
    /** Set when the bank refused this account: a retry sends the same one, so adding an account replaces Retry. */
    onAddBankAccountAgain?: () => void
    isProcessing?: boolean
    error?: string | null
    /** The error is news of a changed fee: confirmed with the same button, not retried. */
    isFeeChange?: boolean
    bankDetails: IBankAccountDetails
    fullName: string
    claimLinkData: ClaimLinkData
    /** What the payout costs and what the bank gets; null when it is free or not known yet. */
    fee?: UsdPayoutFeeQuote | null
}

export function ConfirmBankClaimView({
    onConfirm,
    onBack,
    onOtherMethod,
    onAddBankAccountAgain,
    isProcessing,
    error,
    isFeeChange,
    bankDetails,
    fullName,
    claimLinkData,
    fee,
}: ConfirmBankClaimViewProps) {
    const t = useTranslations('claim')
    const tCommon = useTranslations('common')
    const tWithdraw = useTranslations('withdraw')
    const paidFee = fee && Number(fee.feeUsd) > 0 ? fee : null
    const displayedFullName = useHydrationSnapshot(
        () => {
            if (fullName) return fullName
            if (typeof window !== 'undefined') {
                return sessionStorage.getItem('receiverFullName') ?? ''
            }
            return ''
        },
        () => fullName || ''
    )

    // The same mapping the transfer uses (handleCreateOfframpAndClaim gets this
    // same object): the account type picks the currency, so a UK IBAN shows a
    // EUR rate and a sort code a GBP one — never the account's country.
    const accountType = useMemo(
        () => currencyToAccountType(getOfframpConfigFromAccount(bankDetails).currency),
        [bankDetails]
    )

    const countryCodeForFlag = useMemo(() => {
        return ALL_COUNTRIES_ALPHA3_TO_ALPHA2[bankDetails?.country?.toUpperCase()] ?? bankDetails.country.toUpperCase()
    }, [bankDetails.country])

    // amount in USD from claim link data
    const usdAmount = useMemo(
        () => formatUnits(claimLinkData?.amount ?? 0, claimLinkData?.tokenDecimals) || '0.00',
        [claimLinkData]
    )

    return (
        <PageStack className="justify-between md:min-h-fit">
            <NavHeader title={t('receive')} onPrev={onBack} />
            <PageStack.Center className="gap-4">
                <PeanutActionDetailsCard
                    countryCodeForFlag={countryCodeForFlag.toLowerCase()}
                    transactionType="CLAIM_LINK_BANK_ACCOUNT"
                    recipientType="BANK_ACCOUNT"
                    recipientName={bankDetails.country}
                    amount={usdAmount}
                    tokenSymbol={claimLinkData.tokenSymbol}
                />

                <Card className="rounded-sm">
                    {/* todo: take full name from user, this name rn is of senders */}
                    <PaymentInfoRow label={t('bank.fullName')} value={displayedFullName} />
                    {bankDetails.iban && <PaymentInfoRow label="IBAN" value={bankDetails.iban.toUpperCase()} />}
                    {bankDetails.bic && <PaymentInfoRow label="BIC" value={bankDetails.bic.toUpperCase()} />}
                    {bankDetails.clabe && <PaymentInfoRow label="CLABE" value={bankDetails.clabe.toUpperCase()} />}
                    {bankDetails.accountNumber && (
                        <PaymentInfoRow
                            label={t('bank.accountNumber')}
                            value={bankDetails.accountNumber.toUpperCase()}
                        />
                    )}
                    {bankDetails.routingNumber && (
                        <PaymentInfoRow
                            label={t('bank.routingNumber')}
                            value={bankDetails.routingNumber.toUpperCase()}
                        />
                    )}
                    {/* a paid claim is dollars to dollars: its rate says nothing, and pushes the button down */}
                    {!paidFee && <ExchangeRate accountType={accountType} />}
                    <PaymentInfoRow
                        hideBottomBorder={!paidFee}
                        label={t('fee')}
                        value={paidFee ? formatBankAmount(Number(paidFee.feeUsd), 'USD') : '$0'}
                    />
                    {paidFee && (
                        <PaymentInfoRow
                            hideBottomBorder
                            label={tWithdraw('bank.bankReceives')}
                            value={formatBankAmount(Number(paidFee.bankReceivesUsd), 'USD')}
                        />
                    )}
                </Card>

                <div className="space-y-4">
                    {/* above the button, to be read before a second tap accepts the new fee */}
                    {error && isFeeChange && <Callout priority="info">{error}</Callout>}
                    {/* a claim goes out by standard ACH, so any fee on it is the payout fee */}
                    {paidFee && <UpdatedTermsLine />}
                    {error && onOtherMethod ? (
                        <Button variant="primary" shadowSize="4" onClick={onOtherMethod} className="w-full">
                            {t('guestVerification.otherMethod')}
                        </Button>
                    ) : error && onAddBankAccountAgain ? (
                        <Button variant="primary" shadowSize="4" onClick={onAddBankAccountAgain} className="w-full">
                            {tWithdraw('withdrawToBank')}
                        </Button>
                    ) : error && !isFeeChange ? (
                        <Button
                            variant="primary"
                            shadowSize="4"
                            onClick={onConfirm}
                            disabled={false}
                            loading={false}
                            className="w-full"
                            icon="retry"
                        >
                            {tCommon('retry')}
                        </Button>
                    ) : (
                        <Button
                            variant="primary"
                            shadowSize="4"
                            onClick={onConfirm}
                            disabled={isProcessing}
                            loading={isProcessing}
                            className="w-full"
                            icon="arrow-down"
                        >
                            {t('receiveNow')}
                        </Button>
                    )}

                    {error && !isFeeChange && <Callout priority="error">{error}</Callout>}
                </div>
            </PageStack.Center>
        </PageStack>
    )
}
