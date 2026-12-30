'use client'
import NoteInput from '@/components/Global/NoteInput'
import { Callout } from '@/components/0_Bruddle/Callout'
import NavHeader from '@/components/Global/NavHeader'
import { useDepositAccountsEnabled } from '@/features/deposit-accounts/useDepositAccountsEnabled'
import PeanutActionCard from '@/components/Global/PeanutActionCard'
import QRCodeWrapper from '@/components/Global/QRCodeWrapper'
import AmountInput from '@/components/Global/AmountInput'
import { useTranslations } from 'next-intl'
import { useRef } from 'react'
import { minorUnitDigits } from '@/features/deposit-accounts/payerAmount'
import type { AmountInputSides } from '../requestCurrency'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { useRequestBack, useRequestOrigin } from '@/components/Request/useRequestBack'
import { BankInstructionsToggle } from './BankInstructionsToggle'
import { CreateRequestLinkCta } from './CreateRequestLinkCta'
import { formatCurrency } from '@/utils/general.utils'
import { RequestCurrencyPicker } from './RequestCurrencyPicker'
import { useCreateRequestLink } from './useCreateRequestLink'
import { RequestCreatedView } from './RequestCreatedView'

export const CreateRequestLinkView = () => {
    const tNav = useTranslations('navigation')
    const tCommon = useTranslations('common')
    const t = useTranslations('request')
    const onBack = useRequestBack()
    // "Go to home" only where Done leads home; another origin keeps the plain Done
    const doneGoesHome = useRequestOrigin().split(/[?#]/)[0] === '/home'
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
        handleCurrencyChange,
        handleAttachmentOptionsChange,
        handleTokenAmountSubmit,
        generateLink,
    } = useCreateRequestLink()
    // The amount field reports its sides through three setters in one pass,
    // `setSecondaryAmount` last. They are collected here and handed on once,
    // from that last one, so the hook always reads a matching set.
    const sides = useRef<AmountInputSides>({ primary: '', secondary: '', displayed: '' })

    const dollars = (cents: number) => formatCurrency(cents / 100)
    // The payer's slider, from nothing to the whole bill, with a stop at each equal split.
    const splitSlider = ({ billCents, stops, amountCents, people }: NonNullable<typeof split>) => {
        const valueLabel = people ? t('split.people', { count: people }) : `$${dollars(amountCents)}`
        return {
            showSlider: true,
            maxAmount: billCents / 100,
            sliderProps: {
                'aria-label': t('split.label'),
                max: 100,
                stops: stops.map((stop) => (stop.requestCents / billCents) * 100),
                startLabel: '$0',
                endLabel: `$${dollars(billCents)}`,
                valueLabel,
                disabled: !!requestId || isCreatingLink,
            },
        }
    }

    if (requestId && generatedLink) {
        return (
            <RequestCreatedView
                requestId={requestId}
                generatedLink={generatedLink}
                requestAmount={requestAmount}
                currency={currency}
                bankPayable={bankInstructionsShared}
                onDone={onBack}
                doneGoesHome={doneGoesHome}
            />
        )
    }

    return (
        <PageStack>
            <NavHeader onPrev={onBack} title={tNav('request')} />
            <PageStack.Center className="gap-4 md:my-0">
                {/* board order (17831:78719): card, amount, helper note, qr, message, cta */}
                <PeanutActionCard type="request" />

                <RequestCurrencyPicker
                    currency={currency}
                    onChange={handleCurrencyChange}
                    accountCurrencies={accountCurrencies}
                    bankPayable={bankInstructionsShared}
                    disabled={!!requestId}
                />

                {/* Keyed on the currency: AmountInput reads its denominations
                    once, so a new currency needs a new input. A non-USD request
                    shows its dollar side as the secondary line, as add-money
                    does; with no rate yet it shows the amount alone. */}
                <div className="flex w-full flex-col gap-2">
                    <AmountInput
                        key={currency}
                        className="w-full"
                        initialAmount={requestAmount}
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
                        disabled={!!requestId || isCreatingLink}
                        // `disabled` does not cover the swap button, and a swap
                        // after creation shows a figure the request does not carry
                        hideCurrencyToggle={!!requestId}
                        {...(split && splitSlider(split))}
                        {...(currency !== 'USD' && {
                            // the currency's own minor unit: COP, CLP and PYG have none, and
                            // the API refuses a request with more decimals than the currency has
                            primaryDenomination: {
                                symbol: currency,
                                price: exchangeRate || 1,
                                decimals: minorUnitDigits(currency),
                            },
                            secondaryDenomination:
                                exchangeRate > 0 ? { symbol: 'USD', price: 1, decimals: 2 } : undefined,
                            // the server stores the USD rounded up to the cent; the line shows that figure
                            roundSecondaryUp: true,
                        })}
                    />
                    {split && (
                        <p className="text-center text-body-s text-foreground-secondary" data-testid="request-split">
                            {split.shareCents
                                ? t('split.shares', {
                                      bill: dollars(split.billCents),
                                      share: dollars(split.shareCents),
                                  })
                                : t('split.partOfBill', {
                                      amount: dollars(split.amountCents),
                                      bill: dollars(split.billCents),
                                  })}
                        </p>
                    )}
                </div>

                {/* Blurred until the request exists: a QR beside a failed
                    create read as a link that worked (release 164 QA). */}
                <QRCodeWrapper
                    isBlurred={!requestId}
                    url={qrCodeLink}
                    isLoading={isCreatingLink || isUpdatingRequest}
                />

                <NoteInput
                    placeholder={tCommon('comment')}
                    value={attachmentOptions.message}
                    onChange={(message) => handleAttachmentOptionsChange({ ...attachmentOptions, message })}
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
