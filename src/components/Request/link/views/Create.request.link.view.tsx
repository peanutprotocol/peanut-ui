'use client'
import BaseInput from '@/components/0_Bruddle/BaseInput'
import { Callout } from '@/components/0_Bruddle/Callout'
import NavHeader from '@/components/Global/NavHeader'
import { useDepositAccountsEnabled } from '@/features/deposit-accounts/useDepositAccountsEnabled'
import PeanutActionCard from '@/components/Global/PeanutActionCard'
import QRCodeWrapper from '@/components/Global/QRCodeWrapper'
import AmountInput from '@/components/Global/AmountInput'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'
import { minorUnitDigits } from '@/features/deposit-accounts/payerAmount'
import type { AmountInputSides } from '../requestCurrency'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { useRequestBack } from '@/components/Request/useRequestBack'
import { BankInstructionsToggle } from './BankInstructionsToggle'
import { CreateRequestLinkCta } from './CreateRequestLinkCta'
import { RequestCurrencyPicker } from './RequestCurrencyPicker'
import { RequestSplitPicker } from './RequestSplitPicker'
import { useCreateRequestLink } from './useCreateRequestLink'
import { RequestCreatedView } from './RequestCreatedView'

export const CreateRequestLinkView = () => {
    const tNav = useTranslations('navigation')
    const tCommon = useTranslations('common')
    const onBack = useRequestBack()
    const depositAccountsEnabled = useDepositAccountsEnabled()
    const {
        requestAmount,
        currency,
        accountCurrencies,
        exchangeRate,
        attachmentOptions,
        errorState,
        generatedLink,
        requestId,
        isCreatingLink,
        isUpdatingRequest,
        qrCodeLink,
        bankInstructionsShared,
        split,
        setBankInstructionsShared,
        handleAmountInputChange,
        handleAmountTyped,
        handleSplitPeopleChange,
        handleCurrencyChange,
        handleAttachmentOptionsChange,
        handleTokenAmountSubmit,
        generateLink,
    } = useCreateRequestLink()
    // The amount field reports its sides through three setters in one pass,
    // `setSecondaryAmount` last. They are collected here and handed on once,
    // from that last one, so the hook always reads a matching set.
    const sides = useRef<AmountInputSides>({ primary: '', secondary: '', displayed: '' })
    // The field stops taking `initialAmount` once the requester typed in it, so
    // each count picked remounts it with the new amount.
    const [splitPicks, setSplitPicks] = useState(0)

    if (requestId && generatedLink) {
        return (
            <RequestCreatedView
                requestId={requestId}
                generatedLink={generatedLink}
                requestAmount={requestAmount}
                currency={currency}
                bankPayable={bankInstructionsShared}
                onDone={onBack}
            />
        )
    }

    return (
        <PageStack>
            <NavHeader onPrev={onBack} title={tNav('request')} />
            <PageStack.Center className="gap-4 md:my-0">
                {/* board order (17831:78719): card, amount, helper note, qr, message, cta */}
                <PeanutActionCard type="request" />

                {/* the request's choices sit together, row under row */}
                <div className="flex w-full flex-col">
                    <RequestCurrencyPicker
                        currency={currency}
                        onChange={handleCurrencyChange}
                        accountCurrencies={accountCurrencies}
                        bankPayable={bankInstructionsShared}
                        disabled={!!requestId}
                    />
                    {split && (
                        <RequestSplitPicker
                            {...split}
                            onChange={(people) => {
                                handleSplitPeopleChange(people)
                                setSplitPicks((picks) => picks + 1)
                            }}
                            disabled={!!requestId || isCreatingLink}
                        />
                    )}
                </div>

                {/* Keyed on the currency: AmountInput reads its denominations
                    once, so a new currency needs a new input. A non-USD request
                    shows its dollar side as the secondary line, as add-money
                    does; with no rate yet it shows the amount alone. */}
                <AmountInput
                    key={`${currency}-${splitPicks}`}
                    className="w-full"
                    initialAmount={requestAmount}
                    onAmountTyped={handleAmountTyped}
                    setDisplayedAmount={(value) => {
                        sides.current.displayed = value
                    }}
                    setPrimaryAmount={(value) => {
                        sides.current.primary = value || ''
                    }}
                    setSecondaryAmount={(value) => {
                        sides.current.secondary = value
                        handleAmountInputChange({ ...sides.current })
                    }}
                    onSubmit={handleTokenAmountSubmit}
                    disabled={!!requestId}
                    // `disabled` does not cover the swap button, and a swap
                    // after creation shows a figure the request does not carry
                    hideCurrencyToggle={!!requestId}
                    {...(currency !== 'USD' && {
                        // the currency's own minor unit: COP, CLP and PYG have none, and
                        // the API refuses a request with more decimals than the currency has
                        primaryDenomination: {
                            symbol: currency,
                            price: exchangeRate || 1,
                            decimals: minorUnitDigits(currency),
                        },
                        secondaryDenomination: exchangeRate > 0 ? { symbol: 'USD', price: 1, decimals: 2 } : undefined,
                        // the server stores the USD rounded up to the cent; the line shows that figure
                        roundSecondaryUp: true,
                    })}
                />

                {/* Blurred until the request exists: a QR beside a failed
                    create read as a link that worked (release 164 QA). */}
                <QRCodeWrapper
                    isBlurred={!requestId}
                    url={qrCodeLink}
                    isLoading={isCreatingLink || isUpdatingRequest}
                />

                <BaseInput
                    placeholder={tCommon('comment')}
                    value={attachmentOptions.message}
                    maxLength={140}
                    onChange={(e) => handleAttachmentOptionsChange({ ...attachmentOptions, message: e.target.value })}
                />

                {/* The opt-in belongs before Create: it is what the request is
                    created with, and it cannot be changed afterwards. */}
                {depositAccountsEnabled && !requestId && (
                    <BankInstructionsToggle
                        checked={bankInstructionsShared}
                        onChange={setBankInstructionsShared}
                        disabled={isCreatingLink}
                    />
                )}

                <CreateRequestLinkCta
                    requestId={requestId}
                    isCreatingLink={isCreatingLink}
                    isUpdatingRequest={isUpdatingRequest}
                    onGenerate={generateLink}
                />

                {/* a flow-level failure: not tied to one field, so a Callout */}
                {errorState.showError && (
                    <Callout priority="error" data-testid="request-create-error">
                        {errorState.errorMessage}
                    </Callout>
                )}
            </PageStack.Center>
        </PageStack>
    )
}
