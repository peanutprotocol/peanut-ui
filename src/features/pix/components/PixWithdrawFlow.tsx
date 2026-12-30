'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useModalsContext } from '@/context/ModalsContext'
import { useTranslations } from 'next-intl'
import { parseAsString, useQueryState } from 'nuqs'
import { formatUnits } from 'viem'
import { useRouter } from 'next/navigation'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import {
    PIX_WITHDRAW_PREVIEW,
    PIX_WITHDRAW_STEPS,
    pixWithdrawAmount,
    completePixKey,
} from '@/features/pix/pixFlow.utils'
import { PixKeyStep } from '@/features/pix/components/PixKeyStep'
import { PixSetup } from '@/features/pix/components/PixSetup'
import { PixWithdrawForm, type PixWithdrawAmountSeed } from '@/features/pix/components/PixWithdrawForm'
import { PixWithdrawOutcome } from '@/features/pix/components/PixWithdrawOutcome'
import { usePixRefusalMessage } from '@/features/pix/usePixRefusalMessage'
import { usePixWithdrawSubmit } from '@/features/pix/usePixWithdrawSubmit'
import { usePixPreparation } from '@/features/pix/usePixPreparation'
import { WITHDRAW_BACK_FALLBACK_URL } from '@/features/withdraw/routes'
import { TYPING_SETTLE_MS, usePixQuoteCurrency } from '@/features/pix/usePixQuoteCurrency'
import { usePixPendingTransfer } from '@/features/pix/usePixPendingTransfer'
import { usePixWithdrawDraft } from '@/features/pix/usePixWithdrawDraft'
import { usePixKeySavePrompt } from '@/features/payments/flows/qr-pay/usePixKeySavePrompt'
import { isUnderPixMinimum, pixQuotePrice } from '@/features/pix/pixQuote.utils'
import { pixMinimumBrl } from '@/features/pix/pixRoute.utils'
import { useDebounce } from '@/hooks/useDebounce'
import { useFlowStepper } from '@/hooks/useFlowStepper'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useAuth } from '@/context/authContext'
import { useSendFlowOrigin } from '@/hooks/useSendFlowOrigin'
import { usePendingTransactions } from '@/hooks/wallet/usePendingTransactions'
import { useWallet } from '@/hooks/wallet/useWallet'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { pixApi, type PixKeyInfo, type PixWithdrawDisplay } from '@/services/pix'
import { API_ERROR_CODES, wireErrorCode } from '@/services/api-error'
import type { CapabilityRoute } from '@/types/capabilities'
import { isAmountWithinBalance } from '@/utils/balance.utils'
import { formatBankAmount } from '@/utils/currency'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { estimatedTargetUsd } from '@/features/add-money/drawer/addMoneyDrawerPlan'
import { spendableBalanceOffer } from '@/features/withdraw/amount-validation'
import { pixProviderId } from '@/utils/provider.utils'

/**
 * Withdraw by Pix, for whichever provider the withdraw route names: the own
 * Pix key, then one form (the Pix-key payment form: the amount, its quote and
 * Confirm on one screen; ruling 2026-11-12), then the signature. The URL
 * holds the step and, once Confirm opened the withdrawal, its `?intentId=`;
 * nothing else. The key and the amount (in USD, in reais, or the whole
 * balance) live in the account's draft in this tab's session
 * (`pixWithdrawDraft`), never in the URL, so a refresh keeps the step and the
 * form without the Pix key reaching analytics, history or request logs.
 * Nothing is opened at the provider before Confirm.
 */
export function PixWithdrawFlow({ route }: { route: CapabilityRoute }) {
    const t = useTranslations('pix.withdraw')
    const tShared = useTranslations('pix')
    const tNav = useTranslations('navigation')
    const { setIsQRScannerOpen } = useModalsContext()
    const tCommon = useTranslations('common')
    const tErrors = useTranslations('errors')
    const tHome = useTranslations('home')
    const router = useRouter()
    const { isFromSendFlow } = useSendFlowOrigin()
    const title = tNav(isFromSendFlow ? 'send' : 'withdraw')
    const backToWithdraw = useSafeBack(WITHDRAW_BACK_FALLBACK_URL)
    const { fetchUser } = useAuth()
    // the provider the route names, for the provider row and its sheet
    const providerId = pixProviderId(route.provider)
    const leaveFlow = () => (isFromSendFlow ? router.replace('/send') : backToWithdraw())

    // set once Confirm opened the withdrawal: from then on the URL shows its outcome, never the form again
    const [intentId, setIntentId] = useQueryState('intentId', parseAsString.withDefault(''))
    // the key and the one amount ("Use balance" is spendUsd: the USDC that leaves the wallet, every fee included)
    const { draft, update: updateDraft, clear: clearDraft } = usePixWithdrawDraft()
    const { destination, amountUsd, amountBrl, spendUsd } = draft
    const pixKey = completePixKey(destination)
    // what the key step learned of the key's holder; after a reload the quote names them instead
    const [keyInfo, setKeyInfo] = useState<PixKeyInfo | null>(null)
    const submit = usePixWithdrawSubmit({
        provider: route.provider,
        // From the open withdrawal on, the URL names it and the draft goes: the key and the amount
        // live with the provider, and a reload reads its outcome. A submit that could not name its
        // withdrawal still drops the draft, so a reload cannot send it twice.
        onOpened: (id) => {
            void setIntentId(id)
            clearDraft()
        },
    })
    const { hasPendingTransactions } = usePendingTransactions()

    const isSent = submit.phase === 'funded' || submit.phase === 'unconfirmed'
    // A withdrawal this account submitted with no answer naming it, from this visit or an earlier
    // one: until its lock's window has passed, the page shows it, never a new Confirm. While this
    // visit signs one, the reducer holds it instead.
    const pending = usePixPendingTransfer({ enabled: !intentId && (!submit.opened || isSent) })
    const stepper = useFlowStepper({
        steps: PIX_WITHDRAW_STEPS,
        guards: {
            // an opened withdrawal stays on its form: the URL then holds only its id
            review: { ok: !!pixKey || !!intentId, fallback: 'pix-key' },
            success: { ok: !!intentId || isSent || !!pending },
        },
    })
    const step = stepper.step
    const { goTo } = stepper
    // The funding was sent, the page reloaded after Confirm opened the withdrawal (the signature
    // is gone with the memory), or a submit may have gone out: the last step is the only way on.
    const showOutcome = isSent || (!!intentId && !submit.opened) || !!pending
    useEffect(() => {
        if (showOutcome && step !== 'success') void goTo('success')
    }, [showOutcome, step, goTo])

    const {
        spendableBalance,
        formattedSpendableBalance,
        spendableBalanceDecimal,
        availableSpendableBalance,
        isSpendableBalanceReady,
        isSpendableBalanceSettled,
        spendableBalanceState,
        retryBalance,
    } = useWallet()
    // The amount as typed, in the denomination it was typed in, or the balance when it was tapped.
    // Seeded from the draft, so a reload restores the form.
    const [typedBrl, setTypedBrl] = useState<string | undefined>(amountBrl || undefined)
    const [typedUsd, setTypedUsd] = useState<string | undefined>(amountUsd || spendUsd || undefined)
    const [enteredIn, setEnteredIn] = useState<'local' | 'usd' | 'balance'>(
        amountBrl ? 'local' : spendUsd ? 'balance' : 'usd'
    )
    // What the user entered, in the denomination they entered it. The field's other line is a
    // conversion that moves with the price, not a change of mind, so it never counts as typing.
    const entered = enteredIn === 'local' ? typedBrl : enteredIn === 'usd' ? typedUsd : 'balance'
    const typed = useMemo(() => ({ enteredIn, entered }), [enteredIn, entered])
    // The amount counts once typing stops: the draft keeps it and the provider quotes it, never
    // each keystroke. Until then Confirm waits, so the wallet never signs an amount still changing.
    const settledTyped = useDebounce(typed, TYPING_SETTLE_MS)
    const settled = settledTyped === typed

    // the form is on screen and its amount can still change: once Confirm opened a withdrawal, its numbers stand
    const formOpen = route.state === 'ready' && step === 'review' && !showOutcome && !submit.lockedAfterInit
    // The route states the provider's minimum: an amount under it is refused here, before any quote.
    // The field's estimate is the provider's quote for the reais on screen, not the /fx rate.
    const minimumBrl = pixMinimumBrl(route)
    const brl = usePixQuoteCurrency('withdraw', typedBrl, minimumBrl, formOpen)
    // the form's refusal lines name the same minimum
    const refusalMessage = usePixRefusalMessage(minimumBrl)

    // the API takes one amount: the one the user typed, or the balance they tapped
    const balanceUsd =
        settledTyped.enteredIn === 'balance' && spendableBalance !== undefined
            ? formatUnits(spendableBalance, PEANUT_WALLET_TOKEN_DECIMALS)
            : null
    const typedLocal = settledTyped.enteredIn === 'local' ? (settledTyped.entered ?? '') : ''
    const typedUsdOnly = settledTyped.enteredIn === 'usd' ? (settledTyped.entered ?? '') : ''
    const form = {
        spendUsd: balanceUsd ?? '',
        amountBrl: balanceUsd ? '' : typedLocal,
        amountUsd: balanceUsd || typedLocal ? '' : typedUsdOnly,
    }
    // the draft keeps the settled amount, so a reload restores the form; an opened withdrawal holds its own
    useEffect(() => {
        if (!formOpen) return
        if (
            draft.spendUsd === form.spendUsd &&
            draft.amountBrl === form.amountBrl &&
            draft.amountUsd === form.amountUsd
        )
            return
        updateDraft(form)
    }, [
        formOpen,
        form.spendUsd,
        form.amountBrl,
        form.amountUsd,
        draft.spendUsd,
        draft.amountBrl,
        draft.amountUsd,
        updateDraft,
    ])

    // a balance not read yet, or a read that failed, is neither short nor enough (TASK-24350)
    const balanceUnknown = spendableBalance === undefined
    // a read that failed with nothing running gets Try again; while it loads or retries, Confirm only waits
    const balanceReadFailed = spendableBalanceState.status === 'unavailable' && !spendableBalanceState.isRetrying
    const insufficient = tErrors('insufficientBalance')
    // "Use balance" sends the balance itself (spendUsd), which fits by construction; the estimate
    // beside it is the quote's price for the reais, which can read a cent over
    const balanceError =
        spendableBalance === 0n
            ? insufficient
            : !balanceUnknown &&
                enteredIn !== 'balance' &&
                typedUsd &&
                Number(typedUsd) > 0 &&
                !isAmountWithinBalance(typedUsd, spendableBalance)
              ? insufficient
              : undefined
    // Typed reais are checked against the provider's minimum here; the API checks the credited amount
    // again. Reais converted from USD or the balance are an estimate that a bridge fee can put under
    // the minimum while the payout is not (USD 1 can debit 1.10 USDC and still pay R$5), so there
    // the quote's own payout decides: a short one comes back as the API's minimum refusal.
    const minimumError =
        enteredIn === 'local' && minimumBrl && isUnderPixMinimum(typedBrl, minimumBrl)
            ? tShared('deposit.minimum', { amount: formatBankAmount(minimumBrl, 'BRL') })
            : undefined
    // the minimum leads: adding money cannot make an amount under it payable (Chip on ui#4341)
    const amountError = minimumError ?? balanceError

    const amount = pixWithdrawAmount(form)
    const request = pixKey && amount ? { pixKey, ...amount } : null
    const previewKey = [PIX_WITHDRAW_PREVIEW, request]
    // it asks the API to prepare the signature until its request spent its preparations (below)
    const readPreview = (): Promise<PixWithdrawDisplay> =>
        pixApi.previewWithdrawal(preparation.shouldPrepare(previewKey) ? request! : { ...request!, prepare: false })
    // a focus or reconnect read would prepare again: while a preparation is held, the hook refreshes it
    const unlessHeld = (): boolean => !preparation.holds()
    const preview = useQuery({
        queryKey: previewKey,
        queryFn: readPreview,
        // The form shows it; once Confirm opened the ticket (`?intentId=`), the confirmed numbers stand.
        // Only once the field settled: `amountError` reads the field and the request lags it, so typing
        // over R$3 used to quote R$3 and show its refusal next to the minimum (Aleks, 16 Nov 2026).
        // A short balance still asks for the quote (read only, nothing opens): its debit, every fee
        // included, is what "Add $X" asks for (TASK-25467). Confirm stays off while the error stands.
        enabled: formOpen && settled && !!request && !minimumError && !intentId && !pending,
        retry: false,
        staleTime: 30_000,
        refetchOnWindowFocus: unlessHeld,
        refetchOnReconnect: unlessHeld,
    })

    // a refused route or a paused provider since the screen loaded: the capabilities say where the user stands now
    const previewCode = wireErrorCode(preview.error)
    useEffect(() => {
        if (previewCode === API_ERROR_CODES.ROUTE_NOT_AVAILABLE || previewCode === API_ERROR_CODES.PROVIDER_UNAVAILABLE)
            void fetchUser().catch(() => undefined)
    }, [previewCode, fetchUser])

    // the withdraw funnel's amount step: once per visit, when the amount first settles into a quote request
    const amountEntered = useRef(false)
    useEffect(() => {
        if (!formOpen || !request || amountEntered.current) return
        amountEntered.current = true
        posthog.capture(ANALYTICS_EVENTS.WITHDRAW_AMOUNT_ENTERED, {
            amount_usd: typedUsd,
            method_type: route.provider,
            country: 'brazil',
        })
    }, [formOpen, request, typedUsd, route.provider])

    // The quote for the amount on screen: once Confirm opened the ticket, its own numbers are the
    // ones the wallet signs; else the preview of the settled amount. Null while the amount still
    // changes or its quote is in flight, so Confirm and the exact rows wait for it.
    const display = submit.opened?.display ?? (settled ? (preview.data ?? null) : null)
    // the review's preparation (TASK-25863): Confirm on a prepared review asks the passkey at once
    const preparation = usePixPreparation({
        review: display,
        arrivedAt: preview.dataUpdatedAt,
        idle: formOpen && submit.phase === 'idle',
        request: previewKey,
        read: readPreview,
    })
    // the holder and bank, from any quote of this key or from the key step
    const named = submit.opened?.display ?? preview.data ?? null
    const holderName = named?.holderName ?? keyInfo?.holderName ?? null
    // "Save to favorites", as the Pix-key payment offers it: the key the withdrawal pays (the draft
    // goes when the withdrawal opens), named after its holder, saved once the funding is sent
    const pixKeySave = usePixKeySavePrompt(submit.opened?.display.pixKey ?? pixKey, holderName ?? undefined)
    const { saveAfterPayment: saveKey } = pixKeySave
    useEffect(() => {
        if (isSent) saveKey()
    }, [isSent, saveKey])
    // Once the quote is in hand the field converts with its exact ratio; until then the indicative
    // price. Typed reais, or the balance: reais per USD that leaves the wallet, so the USD under the
    // amount is the debit itself and agrees with the Total row. Typed USD: reais per USD entered,
    // the provider input the quote converts, so the reais under the amount are the payout itself
    // and the debit, a bridge fee larger, stands in the Total row alone. The payout over the debit
    // would read R$4.55 for a USD 1 that pays R$5, and hold the form under the minimum (Chip, ui#4082).
    const exactPrice = display
        ? pixQuotePrice({
              amountBrl: display.amountBrl,
              usdcAmount: settledTyped.enteredIn === 'usd' ? (settledTyped.entered ?? '') : display.withdrawUsd,
          })
        : null
    const price = exactPrice ?? brl.price?.sell ?? null
    // An amount the form quotes whose own quote is not in hand yet (still typed, or in flight): the
    // field's conversion and the rate and fee rows load until it lands, so no older figure shows first.
    // A refusal stops the wait only for the settled amount it answered, never for one still being typed.
    const hasAmount = enteredIn === 'balance' ? !!spendableBalance : Number(entered) > 0
    const awaitingQuote =
        submit.phase === 'idle' && hasAmount && !minimumError && !display && (!settled || !preview.error)

    const fundsShort = !!display && !balanceUnknown && !isAmountWithinBalance(display.withdrawUsd, spendableBalance)
    // A short balance adds the gap in place (TASK-25467), against the live balance as on Send. Reais
    // leave today's USD estimate, so the gap asks for it plus 1%: the quote's debit (bridge and provider
    // fees included) once it answers, else the field's USD while it loads. With no amount there is no
    // gap to add, so an empty field on a $0 balance is not short (the drawer would close at once).
    // The key and the amount stay in the session draft; the URL keeps the step.
    const liveSpendableUsd =
        isSpendableBalanceReady && availableSpendableBalance !== undefined
            ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
            : undefined
    const shortUsd = display ? Number(display.withdrawUsd) : Number(typedUsd) || 0
    const isShort = submit.phase === 'idle' && !minimumError && ((!!balanceError && shortUsd > 0) || fundsShort)
    const addMoney = useAddMoneyAction({
        place: 'withdraw_pix',
        targetUsd: estimatedTargetUsd(shortUsd),
        spendableUsd: liveSpendableUsd,
        balanceSettled: isSpendableBalanceSettled,
        step: `pix:${enteredIn}:${entered ?? ''}`,
        urlState: {},
    })
    const bankSent = isShort ? addMoney.bankSent : undefined
    // "Withdraw $<balance>" only where the balance still pays the provider's minimum after the fees: at the
    // quote's all-in rate (`withdrawUsd × rate − fixedFeeBrl = amountBrl`), so before a quote nothing is offered
    // ponytail: the bridge fee's share grows on a smaller amount, so a balance a few cents over can still be refused
    // the displayed balance, the one balance mode spends and the gate reads (never the live one, which can
    // differ mid-refetch), and never more than the debit asked (Chip on ui#4341)
    const balanceOfferUsd = spendableBalanceOffer(
        spendableBalanceDecimal === undefined ? undefined : Math.min(spendableBalanceDecimal, shortUsd),
        0.01
    )
    const balanceOffer =
        !minimumBrl || balanceOfferUsd === undefined
            ? balanceOfferUsd
            : display && balanceOfferUsd * Number(display.rate) - Number(display.fixedFeeBrl) >= Number(minimumBrl)
              ? balanceOfferUsd
              : undefined
    // "Withdraw $<balance>" is the field's own balance tap, from a button: the form reads its seed at mount
    const [formKey, setFormKey] = useState(0)
    const withdrawBalance = (usd: number) => {
        setTypedUsd(usd.toFixed(2))
        setEnteredIn('balance')
        setFormKey((key) => key + 1)
    }

    if (showOutcome) {
        return (
            <PixWithdrawOutcome
                title={title}
                intentId={submit.opened?.intentId ?? (intentId || null)}
                providerId={providerId}
                // nothing left the wallet: a new withdrawal, from its key (the draft went when it opened)
                onStartAgain={() => {
                    void setIntentId(null)
                    void stepper.goTo('pix-key')
                }}
                onDone={clearDraft}
                sent={
                    isSent && submit.opened
                        ? {
                              phase: submit.phase === 'funded' ? 'funded' : 'unconfirmed',
                              display: submit.opened.display,
                          }
                        : pending
                          ? { phase: 'unconfirmed', display: pending.display }
                          : null
                }
            />
        )
    }

    if (route.state !== 'ready') return <PixSetup title={title} onBack={leaveFlow} route={route} />

    if (step === 'pix-key') {
        return (
            <PixKeyStep
                title={title}
                initialKey={destination}
                onBack={leaveFlow}
                onContinue={(key, info) => {
                    setKeyInfo(info)
                    updateDraft({ destination: key })
                    void stepper.goTo('review')
                }}
            />
        )
    }

    const reconfirm = submit.phase === 'reconfirm'
    // an amount the provider quotes, or has quoted: the opened ticket's, or one the form does not refuse itself
    const quoting = !!submit.opened || (!!request && !amountError && !preview.error)
    // Each refusal offers the one step that can change it: the key step for a refused key, a Retry
    // for a moved quote, a throttled lookup, an outage or a network failure. An amount refusal
    // offers no step: the field is on this screen. Only time helps a withdrawal still on its way,
    // and only support a rejected account (the callout offers it).
    const previewAction = (code: string | undefined) => {
        switch (code) {
            case API_ERROR_CODES.PIX_LIMIT_EXCEEDED:
            case API_ERROR_CODES.PIX_MIN_AMOUNT:
            case API_ERROR_CODES.WITHDRAWAL_IN_PROGRESS:
            case API_ERROR_CODES.PROVIDER_REJECTED:
                return undefined
            // the key itself was refused: back to the key step, the key kept in the field to edit
            case API_ERROR_CODES.PIX_KEY_BLOCKED:
            case API_ERROR_CODES.PIX_KEY_NOT_FOUND:
                return { label: t('changeKey'), onClick: () => void stepper.goTo('pix-key') }
            // a Pix code, not a key: the scanner pays it
            case API_ERROR_CODES.PIX_KEY_IS_QR_CODE:
                return { label: tNav('scanQr'), onClick: () => setIsQRScannerOpen(true) }
            default:
                return { label: tCommon('retry'), onClick: () => void preview.refetch() }
        }
    }
    // The form's one message, under the amount (Aleks, 16 Nov 2026). While the field can change
    // (`idle`), its own error leads: it names the amount on screen, and no quote is asked while it
    // stands, so a refusal or a failed Confirm is of an earlier amount. After Confirm the ladder decides.
    const formError = bankSent
        ? // a bank transfer on its way replaces the low-balance error with its note
          null
        : submit.phase === 'idle' && amountError
          ? { message: amountError }
          : submit.error
            ? // once the withdrawal is open, only a signature that surely sent nothing may be tried again
              {
                  message:
                      submit.lockedAfterInit && !submit.canSignOpened
                          ? `${submit.error} ${t('errors.afterInit')}`
                          : submit.error,
              }
            : preview.error
              ? { message: refusalMessage(preview.error), action: previewAction(wireErrorCode(preview.error)) }
              : fundsShort
                ? { message: insufficient }
                : balanceReadFailed &&
                    submit.phase === 'idle' &&
                    Number(enteredIn === 'local' ? typedBrl : typedUsd) > 0
                  ? // the words Home uses for the same state; Try again reads the balance only, it sends nothing
                    { message: tHome('balanceUnavailable'), retry: () => void retryBalance() }
                  : reconfirm || preparation.movedAgainstUser
                    ? { message: t('quoteMoved'), priority: 'attention' as const }
                    : null

    // the field starts from the amount already typed (a reload, or back from the key step), in its own denomination
    const seed: PixWithdrawAmountSeed | null =
        enteredIn === 'local' && typedBrl
            ? { amount: typedBrl, denomination: 'BRL' }
            : typedUsd
              ? { amount: typedUsd, denomination: 'USD' }
              : null

    return (
        <PixWithdrawForm
            key={formKey}
            addMoneyActions={{
                short: isShort,
                addMoney,
                balanceUsd: balanceOffer,
                onSpendBalance: withdrawBalance,
                fromSendFlow: isFromSendFlow,
                testId: 'withdraw-pix-add-money',
            }}
            title={title}
            // an opened ticket keeps its key and amount: back leaves instead of editing them
            onBack={() => {
                submit.cancelUnsigned()
                if (submit.lockedAfterInit) leaveFlow()
                else void stepper.goTo('pix-key')
            }}
            recipient={{
                pixKey: named?.pixKey ?? pixKey ?? '',
                holderName,
                bankName: named?.bankName ?? keyInfo?.bankName ?? null,
                taxIdMasked: named?.holderTaxIdMasked ?? keyInfo?.holderTaxIdMasked ?? null,
                ownAccount: named?.ownAccount ?? keyInfo?.ownAccount ?? null,
            }}
            save={pixKeySave}
            amount={{
                seed,
                price,
                rateAndFee: brl.rateAndFee,
                pending: awaitingQuote,
                isLoading: brl.isLoading,
                isError: brl.isError,
                onRetry: brl.refetch,
                disabled: submit.phase !== 'idle',
                walletBalance: spendableBalance !== undefined ? formattedSpendableBalance : undefined,
                balanceFillAmount:
                    spendableBalanceDecimal !== undefined && price !== null
                        ? spendableBalanceDecimal * price
                        : undefined,
                onBrlChange: setTypedBrl,
                onUsdChange: setTypedUsd,
                onBalanceFilled: () => setEnteredIn('balance'),
                onAmountTyped: (symbol) => setEnteredIn(symbol.toUpperCase() === 'USD' ? 'usd' : 'local'),
            }}
            display={display}
            // the exact reais where the user typed USD or tapped the balance (typed reais are credited as typed), and the exact
            // wallet debit; each waits for the quote of the amount on screen, and neither shows for an amount the form refuses
            payout={
                quoting && enteredIn !== 'local'
                    ? display
                        ? formatBankAmount(display.amountBrl, 'BRL')
                        : null
                    : undefined
            }
            total={quoting ? (display ? formatBankAmount(display.withdrawUsd, 'USD') : null) : undefined}
            providerId={providerId}
            error={formError}
            isSubmitting={submit.phase === 'starting' || submit.phase === 'signing'}
            canConfirm={
                // the quote of the settled amount is in hand (or the opened ticket's), never an estimate
                !!display &&
                !fundsShort &&
                // another balance-decreasing send is still in flight
                !hasPendingTransactions &&
                // a ticked "Save to favorites" needs its name, as on the payment form
                !pixKeySave.blocksPay &&
                // the review is read again because its preparation aged out: the new figures come first
                !preparation.refreshing &&
                // the open ticket signs from its own numbers; only a new one needs the form's request
                (submit.canSignOpened || (!submit.lockedAfterInit && !!request && !amountError && !balanceUnknown))
            }
            onConfirm={async () => {
                if (submit.canSignOpened) return submit.confirmOpened()
                if (!request || !preview.data) return
                posthog.capture(ANALYTICS_EVENTS.WITHDRAW_CONFIRMED, {
                    amount_usd: preview.data.withdrawUsd,
                    method_type: route.provider,
                    country: 'brazil',
                })
                await submit.submit(request, preview.data, preparation.take(preview.data))
            }}
        />
    )
}
