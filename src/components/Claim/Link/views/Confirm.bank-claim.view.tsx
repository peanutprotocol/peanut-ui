'use client'

import { useHydrationSnapshot } from '@/utils/native-platform'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Callout } from '@/components/0_Bruddle/Callout'
import { ALL_COUNTRIES_ALPHA3_TO_ALPHA2 } from '@/components/AddMoney/consts'
import Card from '@/components/Global/Card'
import NavHeader from '@/components/Global/NavHeader'
import PeanutActionDetailsCard from '@/components/Global/PeanutActionDetailsCard'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { DataRowGroup } from '@/components/0_Bruddle/DataRowGroup'
import { type IBankAccountDetails } from '@/components/AddWithdraw/DynamicBankAccountForm'
import { useMemo } from 'react'
import { type ClaimLinkData } from '@/services/sendLinks'
import { formatUnits } from 'viem'
import ExchangeRate from '@/components/ExchangeRate'
import { currencyToAccountType, getOfframpConfigFromAccount } from '@/utils/bridge.utils'
import { useTranslations } from 'next-intl'
import { formatBankAmount } from '@/utils/currency'
import { AccountType } from '@/interfaces/interfaces'
import { usdFeePartsText } from '@/features/withdraw/fee-text'
import type { UsdClaimFee } from '../useUsdClaimFee'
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
    fee?: UsdClaimFee | null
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

                <Card position="solo" className="divide-y divide-dashed divide-border-default px-4 py-0">
                    <DataRowGroup>
                        {/* todo: take full name from user, this name rn is of senders */}
                        <DataRow label={t('bank.fullName')} value={displayedFullName} />
                        {bankDetails.iban && <DataRow label="IBAN" value={bankDetails.iban.toUpperCase()} />}
                        {bankDetails.bic && <DataRow label="BIC" value={bankDetails.bic.toUpperCase()} />}
                        {bankDetails.clabe && <DataRow label="CLABE" value={bankDetails.clabe.toUpperCase()} />}
                        {bankDetails.accountNumber && (
                            <DataRow label={t('bank.accountNumber')} value={bankDetails.accountNumber.toUpperCase()} />
                        )}
                        {bankDetails.routingNumber && (
                            <DataRow
                                wrapLabel
                                label={t('bank.routingNumber')}
                                value={bankDetails.routingNumber.toUpperCase()}
                            />
                        )}
                    </DataRowGroup>
                    <DataRowGroup>
                        {/* dollars to dollars: the rate says nothing */}
                        {accountType !== AccountType.US && <ExchangeRate accountType={accountType} />}
                        <DataRow
                            label={t('fee')}
                            value={paidFee ? formatBankAmount(Number(paidFee.feeUsd), 'USD') : '$0'}
                            moreInfoText={paidFee?.feeParts && usdFeePartsText(paidFee.feeParts)}
                        />
                        {paidFee && (
                            <DataRow
                                label={tWithdraw('bank.bankReceives')}
                                value={formatBankAmount(Number(paidFee.bankReceivesUsd), 'USD')}
                            />
                        )}
                    </DataRowGroup>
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
                            stationary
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
                            stationary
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
