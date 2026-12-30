'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import CooldownErrorText from '@/components/Global/RainCooldown/CooldownErrorText'
import { AttentionSlot } from '@/features/attention/AttentionSlot'
import { ALL_COUNTRIES_ALPHA3_TO_ALPHA2 } from '@/components/AddMoney/consts'
import Card from '@/components/Global/Card'
import PeanutActionDetailsCard from '@/components/Global/PeanutActionDetailsCard'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { DataRowGroup } from '@/components/0_Bruddle/DataRowGroup'
import { ProviderRow } from '@/components/Provider/ProviderRow'
import type { ProviderId } from '@/types/provider.types'
import { PEANUT_WALLET_TOKEN_SYMBOL } from '@/constants/zerodev.consts'
import { AccountType, type Account } from '@/interfaces/interfaces'
import { type ReviewPayout } from '@/features/withdraw/types'
import { payoutAmounts } from '@/features/withdraw/bank-amount'
import { formatIban } from '@/utils/general.utils'
import { type FC, useState } from 'react'
import { Field } from '@/components/0_Bruddle/Field'
import BaseInput from '@/components/0_Bruddle/BaseInput'
import {
    type BankReferenceProblem,
    type BankReferenceSpec,
    type PayoutDefaultReferenceNoteKey,
    type PayoutNoteKey,
} from '@/features/withdraw/bank-reference'
import { useTranslations } from 'next-intl'
import RateUnavailable from '@/components/Global/RateUnavailable'
import { formatBankAmount, formatFiatRate } from '@/utils/currency'
import { UpdatedTermsLine } from '@/features/withdraw/components/UpdatedTermsLine'
import { usdFeePartsText } from '@/features/withdraw/fee-text'
import { UsdPayoutSpeedChoice } from '@/features/withdraw/components/UsdPayoutSpeedChoice'
import { type UsdPayoutSpeed, type UsdPayoutSpeedOption } from '@/features/withdraw/usd-payout-speed'
import type { UsdMonthlyAllowance } from '@/features/withdraw/useUsdPayoutSpeeds'
import { formatFeePercent } from '@/utils/fee-percent'
import type { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { WithdrawAddMoneyActions } from '@/features/withdraw/components/WithdrawAddMoneyActions'

/** What the Arrives row says for each USD speed. */
const USD_ARRIVAL_KEY = {
    ach: 'speedAchBody',
    ach_same_day: 'speedSameDayHelper',
    wire: 'speedWireBody',
} as const satisfies Record<UsdPayoutSpeed, string>

interface WithdrawBankReviewViewProps {
    bankAccount: Account
    /** USDC that leaves the balance. */
    amount: string
    /** What the bank receives: currency from the account type, bank amount and rate from the quote. */
    payout: ReviewPayout
    /** true while the first rate for a converting payout loads. */
    isRateLoading: boolean
    fromSendFlow: boolean
    /** ISO date a future-dated verification becomes due; shows a non-blocking heads-up. */
    verificationDeadline?: string
    isLoading: boolean
    /** false while the spendable balance or the rail-minimum FX rate loads — submit stays disabled (Chip rounds 3+5). */
    isSubmitReady: boolean
    error: { showError: boolean; errorMessage: string }
    /** the error says that the fee changed: the user confirms the new amounts, nothing failed */
    isFeeChange?: boolean
    balanceErrorMessage: string | null
    /** The limits of the rail's reference field; null when the rail takes none. */
    referenceSpec: BankReferenceSpec | null
    /** `withdraw.bank` key for the rail's payout note; null when we have nothing true to say. */
    payoutNoteKey: PayoutNoteKey | null
    /** Extra sentence that holds only while the user typed no reference; null when the rail has none. */
    payoutDefaultReferenceNoteKey: PayoutDefaultReferenceNoteKey | null
    reference: string
    referenceProblem: BankReferenceProblem | null
    onReferenceChange: (reference: string) => void
    onSubmit: () => void
    /** Set while the quote's last refresh failed: the amounts stay, submit waits for a fresh quote. */
    onRetryQuote?: () => void
    /** Set when the provider refused this amount: Retry would send the same one, so changing it replaces Retry. */
    onChangeAmount?: () => void
    /** Set when the provider refused the saved account for good: add it again replaces Retry. */
    onAddBankAccountAgain?: () => void
    /** The Bridge entity that makes the payout; the Provider row names it. */
    providerId: ProviderId
    /** USD only: same-day ACH or wire, the fee and what the bank receives. */
    usdSpeed?: {
        options: UsdPayoutSpeedOption[]
        selected: UsdPayoutSpeed
        onSelect: (speed: UsdPayoutSpeed) => void
        /** null while the fee is unknown: it loads, or its read failed */
        feeUsd: string | null
        receivedUsd: string | null
        isFeeLoading: boolean
        /** the fee the updated terms introduce is charged, not the wire's own fee alone */
        hasPayoutFee: boolean
        monthlyAllowance: UsdMonthlyAllowance | null
        /** One tap that makes the bank get exactly `usd`, or takes that back; null when there is nothing to offer. */
        exact?: { usd: string; isUndo: boolean; onTap: () => void } | null
    } | null
    /** A short balance adds the gap here (TASK-25467); the drawer and the "on its way" note come with it. */
    addMoney: ReturnType<typeof useAddMoneyAction>
    /** "Withdraw $<balance>": the balance it offers, undefined to hide it */
    spendBalanceUsd?: number
    onSpendBalance: (usd: number) => void
}

/** Review step of the Bridge bank withdraw — dumb view, logic in useBridgeOfframpFlow. */
export const WithdrawBankReviewView: FC<WithdrawBankReviewViewProps> = ({
    bankAccount,
    amount,
    payout,
    isRateLoading,
    fromSendFlow,
    verificationDeadline,
    isLoading,
    isSubmitReady,
    error,
    isFeeChange = false,
    balanceErrorMessage,
    referenceSpec,
    payoutNoteKey,
    payoutDefaultReferenceNoteKey,
    reference,
    referenceProblem,
    onReferenceChange,
    onSubmit,
    onRetryQuote,
    onChangeAmount,
    onAddBankAccountAgain,
    usdSpeed,
    providerId,
    addMoney,
    spendBalanceUsd,
    onSpendBalance,
}) => {
    // a half-typed reference is not an error yet — name the problem on blur
    const [referenceTouched, setReferenceTouched] = useState(false)
    const t = useTranslations('withdraw')
    const tNav = useTranslations('navigation')
    const tCommon = useTranslations('common')
    const tRate = useTranslations('exchangeRate.row')
    const tManteca = useTranslations('addMoney.manteca')

    // The flag is the account's own country, read off the IBAN, not the one
    // picked upstream (QA round 3, W1). The country never picks the currency:
    // that is `payout`, from the account type, because a UK IBAN is paid EUR.
    const accountCountryCode = (
        ALL_COUNTRIES_ALPHA3_TO_ALPHA2[bankAccount?.details?.countryCode ?? ''] ??
        bankAccount?.details?.countryCode ??
        ''
    ).toLowerCase()

    const { headline, secondary } = payoutAmounts(amount, payout)
    // who the bank shows as the sender is a fact about the provider: its sheet says it
    const senderNoteKey = payoutNoteKey === 'payoutReferenceReplacesDefaultSepa' ? null : payoutNoteKey
    const usdFeeParts = usdSpeed?.options.find(({ speed }) => speed === usdSpeed.selected)?.feeParts
    const allowance = usdSpeed?.monthlyAllowance
    const usdFeeInfo = [
        usdFeeParts && usdFeePartsText(usdFeeParts),
        allowance &&
            t(Number(allowance.freeRemainingUsd) > 0 ? 'bank.freeMonthly' : 'bank.freeMonthlyUsed', {
                free: formatBankAmount(Number(allowance.freeMonthlyUsd), 'USD'),
                percent: formatFeePercent(allowance.percent),
                left: formatBankAmount(Number(allowance.freeRemainingUsd), 'USD'),
            }),
    ]
        .filter(Boolean)
        .join('. ')
    const convertsCurrency = payout.currency.toLowerCase() !== 'usd'

    const referenceErrorText = (problem: BankReferenceProblem) => {
        if (!referenceSpec) return undefined
        if (problem === 'tooShort') return t('bank.referenceTooShort', { min: referenceSpec.minLength })
        if (problem === 'tooLong') return t('bank.referenceTooLong', { max: referenceSpec.maxLength })
        return t(`bank.${referenceSpec.invalidCharsKey}`)
    }

    const getBicAndRoutingNumber = () => {
        if (bankAccount.type === AccountType.US) {
            return bankAccount.routingNumber?.toUpperCase() ?? 'N/A'
        } else if (bankAccount.type === AccountType.CLABE) {
            return bankAccount.identifier?.toUpperCase() ?? 'N/A'
        } else if (bankAccount.type === AccountType.GB) {
            return bankAccount.sortCode ?? 'N/A'
        }
        return 'N/A'
    }

    return (
        <div className="my-auto space-y-4 flex h-full w-full flex-col justify-center pb-4">
            <PeanutActionDetailsCard
                countryCodeForFlag={accountCountryCode}
                transactionType={'WITHDRAW_BANK_ACCOUNT'}
                recipientType={'BANK_ACCOUNT'}
                recipientName={bankAccount?.identifier ?? t('bank.bankAccount')}
                amount={amount}
                amountDisplay={headline}
                secondaryAmount={secondary}
                tokenSymbol={PEANUT_WALLET_TOKEN_SYMBOL}
                isFromSendFlow={fromSendFlow}
            />

            {/* An IBAN outside the euro area (UK, Poland, Sweden…) is paid EUR; its bank converts. */}
            {payout.bankConvertsTo && (
                <Callout priority="info" title={t('bank.eurTitle')}>
                    {t('bank.eurDescription')}
                </Callout>
            )}

            <AttentionSlot id="bank-transfer" context={{ advisoryDeadline: verificationDeadline ?? null }} />

            {!!usdSpeed?.options.length && (
                <UsdPayoutSpeedChoice
                    options={usdSpeed.options}
                    selected={usdSpeed.selected}
                    onSelect={usdSpeed.onSelect}
                    disabled={isLoading}
                />
            )}

            {/* Who, then what moves (receipt-rows ruling): the destination account
                in one group, the amounts and the provider in another. USD adds
                an Arrives group between them, and its fee is the chosen speed's. */}
            <Card position="solo" className="divide-y divide-dashed divide-border-default px-4 py-0">
                <DataRowGroup>
                    {/* The holder is whoever the account was saved under — often not
                        the user (a parent, a partner). When no name was stored, leave
                        the row out: the user's own name here would be a wrong claim. */}
                    {bankAccount?.details?.accountOwnerName && (
                        <DataRow label={t('bank.accountOwner')} value={bankAccount.details.accountOwnerName} />
                    )}
                    {bankAccount?.type === AccountType.IBAN ? (
                        <>
                            <DataRow
                                label={t('bank.iban')}
                                value={
                                    bankAccount?.identifier
                                        ? formatIban(bankAccount.identifier)
                                        : '' /* fallback to empty string to avoid runtime error */
                                }
                            />
                            {/* The form no longer asks for a BIC, so a new euro
                                account has none. Show the row only for the saved
                                accounts that still carry one — an empty "N/A" row
                                tells the user nothing. */}
                            {bankAccount.bic && <DataRow label={t('bank.bic')} value={bankAccount.bic.toUpperCase()} />}
                        </>
                    ) : bankAccount?.type === AccountType.CLABE ? (
                        <DataRow label={t('bank.clabe')} value={bankAccount?.identifier.toUpperCase()} />
                    ) : bankAccount?.type === AccountType.CO_BANK_TRANSFER ? (
                        // A Colombian account is named by its number alone; the bank
                        // code is not shown back to the user.
                        <DataRow label={t('bank.accountNumber')} value={bankAccount?.identifier} />
                    ) : bankAccount?.type === AccountType.GB ? (
                        <>
                            <DataRow label={t('bank.accountNumber')} value={bankAccount?.identifier} />
                            <DataRow label={t('bank.sortCode')} value={getBicAndRoutingNumber()} />
                        </>
                    ) : (
                        <>
                            <DataRow label={t('bank.accountNumber')} value={bankAccount?.identifier} />
                            <DataRow wrapLabel label={t('bank.routingNumber')} value={getBicAndRoutingNumber()} />
                        </>
                    )}
                </DataRowGroup>
                {usdSpeed && (
                    <DataRowGroup>
                        <DataRow label={t('bank.arrives')} value={t(`bank.${USD_ARRIVAL_KEY[usdSpeed.selected]}`)} />
                    </DataRowGroup>
                )}
                <DataRowGroup>
                    {convertsCurrency && (
                        <DataRow
                            loading={isRateLoading}
                            label={tCommon('exchangeRate')}
                            value={
                                payout.rate
                                    ? `1 USD ≈ ${formatFiatRate(payout.rate)} ${payout.currency.toUpperCase()}`
                                    : '-'
                            }
                            moreInfoText={tRate('approximate')}
                        />
                    )}
                    {usdSpeed ? (
                        // the tabs carry no price, so a screen reader hears the new one after a pick
                        <div aria-live="polite" aria-atomic="true">
                            <DataRow
                                loading={usdSpeed.isFeeLoading}
                                label={t('bank.fee')}
                                moreInfoText={usdFeeInfo || undefined}
                                value={
                                    usdSpeed.feeUsd === null
                                        ? '-'
                                        : Number(usdSpeed.feeUsd) > 0
                                          ? formatBankAmount(Number(usdSpeed.feeUsd), 'USD')
                                          : t('bank.speedFree')
                                }
                            />
                            <DataRow
                                loading={usdSpeed.isFeeLoading}
                                label={t('bank.bankReceives')}
                                value={
                                    usdSpeed.receivedUsd === null
                                        ? '-'
                                        : formatBankAmount(Number(usdSpeed.receivedUsd), 'USD')
                                }
                            />
                        </div>
                    ) : (
                        <DataRow label={t('bank.fee')} value="$0" />
                    )}
                    {usdSpeed?.exact && (
                        // the line stays while the withdrawal is sent, so the button does not move under the tap
                        <div className="-mt-2 flex h-7 justify-end pb-3">
                            {!isLoading && (
                                <LinkButton onClick={usdSpeed.exact.onTap} data-testid="withdraw-exact-amount">
                                    {usdSpeed.exact.isUndo
                                        ? t('bank.exactUndo')
                                        : t('bank.exactAmount', {
                                              amount: formatBankAmount(Number(usdSpeed.exact.usd), 'USD'),
                                          })}
                                </LinkButton>
                            )}
                        </div>
                    )}
                    <ProviderRow providerId={providerId}>
                        {senderNoteKey && (
                            <p className="text-body-s text-foreground-secondary">{t(`bank.${senderNoteKey}`)}</p>
                        )}
                    </ProviderRow>
                </DataRowGroup>
            </Card>

            {payoutNoteKey && !senderNoteKey && (
                <p className="text-body-xs text-foreground-secondary">
                    {t(`bank.${payoutNoteKey}`)}
                    {/* The default reference carries the user's name, and a
                        reference they type replaces it. Say so only while they
                        have typed none — after that the note above is the whole
                        story. */}
                    {payoutDefaultReferenceNoteKey && !reference.trim() && (
                        <> {t(`bank.${payoutDefaultReferenceNoteKey}`)}</>
                    )}
                </p>
            )}

            {referenceSpec && (
                <Field
                    label={t('bank.reference')}
                    htmlFor="withdraw-bank-reference"
                    // After a failed submit there is nothing left to finish
                    // typing, so the reason shows without waiting for a blur.
                    error={
                        (referenceTouched || error.showError) && referenceProblem
                            ? referenceErrorText(referenceProblem)
                            : undefined
                    }
                >
                    <BaseInput
                        id="withdraw-bank-reference"
                        value={reference}
                        maxLength={referenceSpec.maxLength}
                        // the transfer is created with the reference; it cannot change after
                        disabled={isLoading}
                        onChange={(e) => onReferenceChange(e.target.value)}
                        onBlur={() => setReferenceTouched(true)}
                        className="text-body-s"
                    />
                </Field>
            )}

            {/* above the button: under it, the bottom bar covers the news that a second tap would accept */}
            {error.showError && isFeeChange && <Callout priority="info">{error.errorMessage}</Callout>}
            {usdSpeed?.hasPayoutFee && <UpdatedTermsLine />}
            {onRetryQuote && <RateUnavailable onRetry={onRetryQuote} />}
            {error.showError && onAddBankAccountAgain ? (
                <Button shadowSize="4" className="w-full" onClick={onAddBankAccountAgain}>
                    {t('withdrawToBank')}
                </Button>
            ) : error.showError && onChangeAmount ? (
                <Button shadowSize="4" className="w-full" onClick={onChangeAmount}>
                    {tManteca('changeAmount')}
                </Button>
            ) : error.showError && !isFeeChange ? (
                <Button
                    // Same guards as the normal submit below: the flow hook
                    // returns early on a reference problem or a quote that is
                    // not current, so without them Retry looks live and does nothing.
                    disabled={isLoading || !!referenceProblem || !isSubmitReady}
                    onClick={onSubmit}
                    loading={isLoading}
                    shadowSize="4"
                    className="w-full"
                    icon="retry"
                >
                    {tCommon('retry')}
                </Button>
            ) : (
                <WithdrawAddMoneyActions
                    short={!!balanceErrorMessage}
                    addMoney={addMoney}
                    balanceUsd={spendBalanceUsd}
                    onSpendBalance={onSpendBalance}
                    fromSendFlow={fromSendFlow}
                    testId="withdraw-bank-add-money"
                >
                    <Button
                        icon="arrow-up"
                        loading={isLoading}
                        shadowSize="4"
                        onClick={onSubmit}
                        disabled={
                            isLoading || !bankAccount || !!balanceErrorMessage || !isSubmitReady || !!referenceProblem
                        }
                        className="w-full"
                    >
                        {tNav(fromSendFlow ? 'send' : 'withdraw')}
                    </Button>
                </WithdrawAddMoneyActions>
            )}
            {error.showError && !isFeeChange && (
                <Callout priority="error">
                    <CooldownErrorText message={error.errorMessage} />
                </Callout>
            )}
            {/* a bank transfer on its way replaces the low-balance error with its note */}
            {balanceErrorMessage && !addMoney.bankSent && <Callout priority="error">{balanceErrorMessage}</Callout>}
        </div>
    )
}
