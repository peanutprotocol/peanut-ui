'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { DataRowGroup } from '@/components/0_Bruddle/DataRowGroup'
import { Field } from '@/components/0_Bruddle/Field'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import AmountInput from '@/components/Global/AmountInput'
import Card from '@/components/Global/Card'
import NavHeader from '@/components/Global/NavHeader'
import LimitsWarningCard from '@/features/limits/components/LimitsWarningCard'
import { getLimitsWarningCardProps } from '@/features/limits/utils'
import { type useLimitsValidation } from '@/features/limits/hooks/useLimitsValidation'
import { shouldShowAmountError } from '@/features/limits/amount-error-gating'
import { type FlowErrorState } from '@/interfaces/interfaces'
import { formatBankAmount } from '@/utils/currency'
import { useState, type FC } from 'react'
import { useTranslations } from 'next-intl'
import { spendableBalanceOffer } from '../amount-validation'
import { useAmountErrorScroll } from '../useAmountErrorScroll'
import { type BankCost } from '../types'
import { WithdrawShortfallActions, type WithdrawShortfall } from '../components/WithdrawShortfallActions'

interface WithdrawAmountViewProps {
    pageTitle: string
    heading: string
    initialAmount: string
    walletBalance: string
    /** Full-precision spendable balance — tapping the balance row fills the field with it (floored to cents). */
    balanceFillAmount: number
    onBalanceFilled: (value: string) => void
    onAmountChange: (value: string | undefined) => void
    onBack: () => void
    onContinue: () => void
    continueDisabled: boolean
    isLoading?: boolean
    error: FlowErrorState
    isCryptoWithdraw: boolean
    limitsValidation?: ReturnType<typeof useLimitsValidation>
    /**
     * Set for a bank account paid in EUR, GBP, MXN or COP (TASK-23054): the field
     * takes the bank amount in that currency, or dollars, and `onAmountChange`
     * always gets the USD of it.
     */
    bankAmount?: {
        /** ISO code shown in the field, e.g. 'EUR'. */
        currency: string
        /** Destination units per 1 USD, fees included. */
        rate: number
        /** The sum as it was entered: a total in USD, or what the bank gets in its currency. */
        entered: { amount: string; denomination: string }
        /** The currency the field shows: 'USD' when the user had toggled it. */
        initialDenomination: string
        onAmountEntered: (value: string, denomination: string) => void
        /** The field's currency toggle: 'USD' when the user types the USD amount instead. */
        onDenominationChange: (symbol: string) => void
    }
    /**
     * Set for a dollar bank account (TASK-26382): the field takes what the bank gets, in cents.
     */
    isUsdBank?: boolean
    /** What a bank withdrawal costs (dollars by standard ACH), shown while there is a fee. */
    cost?: BankCost | null
    /** The amount is above the balance: "Add $X" and "Withdraw $<balance>" replace Continue (TASK-25467). */
    shortfall?: WithdrawShortfall
    /** A new value fills the balance into the field, as a tap on the balance row does. */
    fillBalanceRequest?: number
}

/** Amount step of the withdraw flow — dumb view, state lives in the flow hook + URL. */
export const WithdrawAmountView: FC<WithdrawAmountViewProps> = ({
    pageTitle,
    heading,
    initialAmount,
    walletBalance,
    balanceFillAmount,
    onBalanceFilled,
    onAmountChange,
    onBack,
    onContinue,
    continueDisabled,
    isLoading = false,
    error,
    isCryptoWithdraw,
    limitsValidation,
    bankAmount,
    isUsdBank = false,
    cost,
    shortfall,
    fillBalanceRequest,
}) => {
    const tCommon = useTranslations('common')
    const tBank = useTranslations('withdraw.bank')
    const [editCount, setEditCount] = useState(0)
    const onAmountTyped = () => setEditCount((count) => count + 1)

    // only show limits card for bank/manteca withdrawals, not crypto
    const showLimitsCard = !isCryptoWithdraw && (limitsValidation?.isBlocking || limitsValidation?.isWarning)
    const limitsCardProps =
        showLimitsCard && limitsValidation
            ? getLimitsWarningCardProps({ validation: limitsValidation, flowType: 'offramp', currency: 'USD' })
            : null
    const amountError = shouldShowAmountError({
        // a bank transfer on its way replaces the low-balance error with its note
        showError: error.showError && !!error.errorMessage && !shortfall?.bankSent,
        showsLimitsCard: !isCryptoWithdraw,
        limitsBlocking: limitsValidation?.isBlocking ?? false,
    })
        ? error.errorMessage
        : undefined
    const amountField = useAmountErrorScroll(amountError)

    return (
        <PageStack>
            <NavHeader title={pageTitle} onPrev={onBack} />
            <PageStack.Center className="gap-4">
                <div className="text-heading-xs text-foreground-primary">{heading}</div>
                <Field {...amountField} error={amountError} errorTestId="error-alert">
                    {bankAmount ? (
                        <AmountInput
                            initialAmount={bankAmount.entered.amount}
                            initialAmountDenomination={bankAmount.entered.denomination}
                            initialDenomination={bankAmount.initialDenomination}
                            onAmountEntered={bankAmount.onAmountEntered}
                            onAmountTyped={onAmountTyped}
                            setSecondaryAmount={onAmountChange}
                            setCurrentDenomination={bankAmount.onDenominationChange}
                            primaryDenomination={{ symbol: bankAmount.currency, price: bankAmount.rate, decimals: 2 }}
                            secondaryDenomination={{ symbol: 'USD', price: 1, decimals: 2 }}
                            // the quote rounds the USDC up to the cent; the line and the balance check match it
                            roundSecondaryUp
                            // with a fee, the other side of the entered sum is what the rows below state
                            pricedConversion={
                                cost && Number(cost.feeUsd) > 0
                                    ? bankAmount.entered.denomination === 'USD'
                                        ? cost.bankReceives
                                        : cost.totalUsd
                                    : undefined
                            }
                            walletBalance={walletBalance}
                            // the whole balance is a total in USD, whatever currency the field shows
                            balanceFillAmount={spendableBalanceOffer(balanceFillAmount, 0) ?? 0}
                            balanceFillDenomination="USD"
                            fillBalanceRequest={fillBalanceRequest}
                        />
                    ) : (
                        <AmountInput
                            initialAmount={initialAmount}
                            onAmountTyped={onAmountTyped}
                            setPrimaryAmount={onAmountChange}
                            primaryDenomination={{
                                symbol: '$',
                                price: 1,
                                // USDC decimals, to be able to pay exactly; a bank takes cents
                                decimals: isUsdBank ? 2 : 6,
                            }}
                            walletBalance={walletBalance}
                            balanceFillAmount={balanceFillAmount}
                            onBalanceFilled={onBalanceFilled}
                            fillBalanceRequest={fillBalanceRequest}
                            hideCurrencyToggle
                        />
                    )}
                </Field>

                {cost && Number(cost.feeUsd) > 0 && (
                    <Card position="solo" className="w-full px-4 py-0" data-testid="withdraw-amount-cost">
                        <DataRowGroup>
                            <DataRow
                                label={tBank('bankReceives')}
                                value={formatBankAmount(cost.bankReceives, cost.currency)}
                            />
                            <DataRow label={tBank('fee')} value={formatBankAmount(cost.feeUsd, 'USD')} />
                            <DataRow label={tBank('total')} value={formatBankAmount(cost.totalUsd, 'USD')} />
                        </DataRowGroup>
                    </Card>
                )}

                {limitsCardProps && <LimitsWarningCard {...limitsCardProps} />}

                <WithdrawShortfallActions
                    shortfall={shortfall}
                    isPricePending={isLoading}
                    editCount={editCount}
                    // "Withdraw $<balance>" continues as this button would, enabled or not
                    onContinue={() => {
                        if (!continueDisabled && !isLoading) onContinue()
                    }}
                >
                    <Button
                        variant="primary"
                        shadowSize="4"
                        data-testid="withdraw-amount-continue"
                        onClick={onContinue}
                        disabled={continueDisabled}
                        loading={isLoading}
                        className="w-full"
                    >
                        {tCommon('continue')}
                    </Button>
                </WithdrawShortfallActions>
            </PageStack.Center>
        </PageStack>
    )
}
