'use client'

/**
 * input view for contribute pot flow
 *
 * displays:
 * - recipient card with pot progress (amount collected / total)
 * - amount input with slider (defaults to smart suggestion)
 * - payment method options
 * - contributors drawer (see who else paid)
 *
 * executes payment directly on submit
 */

import NavHeader from '@/components/Global/NavHeader'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { FieldError } from '@/components/0_Bruddle/FieldError'
import { Callout } from '@/components/0_Bruddle/Callout'
import CooldownErrorText from '@/components/Global/RainCooldown/CooldownErrorText'
import AmountInput from '@/components/Global/AmountInput'
import UserCard from '@/components/User/UserCard'
import SupportCTA from '@/components/Global/SupportCTA'
import { useContributePotFlow } from '../useContributePotFlow'
import { useEffect, useState } from 'react'
import { useAuth } from '@/context/authContext'
import { RequestPotActionList } from '../components/RequestPotActionList'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useTranslations } from 'next-intl'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { formatBankAmount } from '@/utils/currency'
import { formatTokenAmount } from '@/utils/general.utils'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'

export function ContributePotInputView() {
    const onBack = useSafeBack('/')
    const t = useTranslations('payment')
    const { isFetchingUser } = useAuth()
    const {
        amount,
        lastSuggestedAmount,
        setLastSuggestedAmount,
        request,
        recipient,
        error,
        formattedBalance,
        balanceFillAmount,
        canProceed,
        hasSufficientBalance,
        isInsufficientBalance,
        isBalancePending,
        liveSpendableUsd,
        isSpendableBalanceSettled,
        isLoggedIn,
        isLoading,
        totalAmount,
        totalCollected,
        remainingAmount,
        contributors,
        sliderDefaults,
        setAmount,
        executeContribution,
        setCurrentView,
    } = useContributePotFlow()

    // What the field shows when this screen mounts. An amount that is only the
    // last suggestion is not the payer's: the field starts empty and takes the
    // fresh suggestion, so after somebody else paid it no longer offers the old
    // remainder. A typed amount survives (TASK-23856). Read once, at mount: the
    // field reports every change back into `amount` itself.
    const [initialAmount] = useState(() => (amount === lastSuggestedAmount ? '' : amount))
    // as the field reports it: the figure it shows, without thousands separators
    const suggestedAmountText = sliderDefaults.suggestedAmount
        ? (formatTokenAmount(sliderDefaults.suggestedAmount.toString(), 2) ?? '').replace(/,/g, '')
        : ''
    useEffect(() => {
        if (suggestedAmountText) setLastSuggestedAmount(suggestedAmountText)
    }, [suggestedAmountText, setLastSuggestedAmount])

    // a short balance adds the gap in place (TASK-25467): the drawer comes back to this pot, amount in the URL
    const addMoney = useAddMoneyAction({
        place: 'pot',
        targetUsd: parseFloat(amount) || 0,
        spendableUsd: liveSpendableUsd,
        balanceSettled: isSpendableBalanceSettled,
        step: `${request?.uuid ?? ''}:${amount}`,
        urlState: { amount, suggested: lastSuggestedAmount },
    })

    // handle submit - directly execute contribution
    const handlePayWithPeanut = () => {
        if (canProceed && hasSufficientBalance && !isLoading) {
            executeContribution()
        }
    }

    // handle External Wallet click
    const [isExternalWalletLoading, setIsExternalWalletLoading] = useState(false)
    const handleOpenExternalWalletFlow = async () => {
        if (canProceed && !isLoading) {
            setIsExternalWalletLoading(true)
            try {
                const res = await executeContribution(true, true) // return after creating charge
                // proceed only if charge is created successfully
                if (res && res.success) {
                    setCurrentView('EXTERNAL_WALLET')
                }
            } finally {
                setIsExternalWalletLoading(false)
            }
        }
    }

    const askedCurrency = request?.currency?.toUpperCase()
    const askedValue = Number(request?.requestedAmount)
    const askedAmount =
        askedCurrency && askedCurrency !== 'USD' && askedValue > 0
            ? formatBankAmount(askedValue, askedCurrency)
            : undefined

    // determine button state
    const isAmountEntered = !!amount && parseFloat(amount) > 0

    return (
        <div className="flex min-h-inherit flex-col justify-between gap-8">
            <NavHeader onPrev={onBack} title={t('headers.pay')} />

            <PageStack.Center className="gap-4">
                {/* recipient card with pot info */}
                {recipient && (
                    <UserCard
                        type="request_pay"
                        username={recipient.username}
                        // a requester with no Peanut user behind the request shows as the address it is
                        {...(recipient.person
                            ? { recipientType: 'USERNAME' as const, person: recipient.person }
                            : { recipientType: 'ADDRESS' as const })}
                        isVerified={recipient.isVerified}
                        message={request?.reference || ''}
                        fileUrl={request?.attachmentUrl || ''}
                        amount={totalAmount}
                        amountCollected={totalCollected}
                        isRequestPot={true}
                        contributors={contributors}
                    />
                )}

                {/* A request asked in another currency leads with what it asks for.
                    The card above and the field below are in dollars, because that
                    is what Peanut settles in; without this line the asked amount
                    only showed in a grey note under the payment methods. */}
                {askedAmount && (
                    <TitleBlock
                        size="s"
                        align="center"
                        title={t('requestAsksFor', { amount: askedAmount })}
                        description={t('requestAsksForDollars', { amount: formatBankAmount(totalAmount, 'USD') })}
                        data-testid="request-asked-amount"
                    />
                )}

                {/* amount input with slider + its field error form one column, 4px apart */}
                <div className="flex flex-col gap-1">
                    <AmountInput
                        initialAmount={initialAmount}
                        setPrimaryAmount={setAmount}
                        onSubmit={handlePayWithPeanut}
                        walletBalance={isLoggedIn ? formattedBalance : undefined}
                        balanceFillAmount={isLoggedIn ? balanceFillAmount : undefined}
                        hideBalance={!isLoggedIn}
                        hideCurrencyToggle={true}
                        showSlider={remainingAmount > 0}
                        maxAmount={remainingAmount}
                        defaultSliderValue={sliderDefaults.percentage}
                        defaultSliderSuggestedAmount={sliderDefaults.suggestedAmount}
                    />
                    {isInsufficientBalance && !addMoney.bankSent && (
                        <FieldError>{t('errors.insufficientRequest')}</FieldError>
                    )}
                </div>

                {/* error display */}
                {error.showError && (
                    <Callout priority="error">
                        <CooldownErrorText message={error.errorMessage} />
                    </Callout>
                )}

                {/* payment options */}
                <RequestPotActionList
                    isAmountEntered={isAmountEntered}
                    usdAmount={amount}
                    recipientUserId={recipient?.userId}
                    person={recipient?.person}
                    requestMessage={request?.reference || ''}
                    requestId={request?.uuid}
                    bankPayable={!!request?.bankInstructionsShared}
                    remainingUsd={totalAmount > 0 ? remainingAmount : undefined}
                    requestTokenSymbol={request?.tokenSymbol}
                    requestCurrency={request?.currency}
                    balance={{ hasSufficientBalance, isInsufficientBalance, isBalancePending }}
                    addMoney={addMoney}
                    onPayWithPeanut={handlePayWithPeanut}
                    isPaymentLoading={isLoading && !isExternalWalletLoading}
                    isExternalWalletLoading={isExternalWalletLoading}
                    onPayWithExternalWallet={handleOpenExternalWalletFlow}
                />
                {addMoney.drawer}
            </PageStack.Center>

            {/* support cta */}
            {!isFetchingUser && <SupportCTA />}
        </div>
    )
}
