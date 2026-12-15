'use client'
import { useNativePlatform } from '@/utils/native-platform'

import { countryData } from '@/components/AddMoney/consts'
import countryCurrencyMappings, { isNonEuroSepaCountry, isUKCountry } from '@/constants/countryCurrencyMapping'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useAuth } from '@/context/authContext'
import { useOnrampFlow } from '@/context/OnrampFlowContext'
import { useLimitsValidation } from '@/features/limits/hooks/useLimitsValidation'
import { useBankRegionIntent } from '@/hooks/useBankRegionIntent'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useCreateOnramp, GENERIC_ONRAMP_ERROR } from '@/hooks/useCreateOnramp'
import { useSubmissionKey } from '@/hooks/useSubmissionKey'
import { useCurrency } from '@/hooks/useCurrency'
import { useEeaUpliftFunnel } from '@/hooks/useEeaUpliftFunnel'
import { useGateActions } from '@/hooks/useGateActions'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useTosGuard } from '@/hooks/useTosGuard'
import { useWaitingOnProviderModal } from '@/hooks/useWaitingOnProviderModal'
import { useWallet } from '@/hooks/wallet/useWallet'
import { getCurrencyConfig, getMinimumAmount, railJurisdictionForBank } from '@/utils/bridge.utils'
import { gateRemedy, nextDepositStep } from '@/utils/capability-gate'
import { headsUpDeadline } from '@/utils/bridge-tasks.utils'
import { upliftTriggerFromGate } from '@/utils/eea-uplift.utils'
import { formatUsdcBalance } from '@/utils/balance.utils'
import { addMoneyCountryUrl } from '@/utils/native-routes'
import { useTranslations } from 'next-intl'
import { useParams, useRouter } from 'next/navigation'
import { informationRequestHref } from '@/features/information-requests/informationRequestRoutes'
import { useQueryState, useQueryStates, parseAsString, parseAsStringEnum } from 'nuqs'
import posthog from 'posthog-js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { BridgeBankStep } from './types'

/**
 * flow hook for the Bridge SEPA bank deposit page — owns every behaviour so
 * the view stays dumb (same model as features/home/useHomeFlow). Only mounted
 * for non-Manteca countries — AddMoneyBankPage bounces BR/AR away before this
 * ever runs, so none of its data hooks / URL-state effects run for a Manteca
 * deep link.
 */
export function useBridgeBankFlow() {
    const native = useNativePlatform()
    const params = useParams()
    // country comes from the path on web, from ?country= on native (nuqs per
    // the URL-as-State rule; read-only here)
    const [countryFromQuery] = useQueryState('country', parseAsString)
    const t = useTranslations('addMoney')
    const tCommon = useTranslations('common')

    // URL state - persisted in query params
    // Example: /add-money/mexico/bank?step=inputAmount&amount=500
    // history stays at the nuqs default ('replace'): `amount` is rewritten on every
    // keystroke, so 'push' would stack a browser-history entry per character and the
    // NavHeader back button (useSafeBack → router.back()) would only step through stale
    // amounts of this same screen instead of leaving it. The URL stays shareable either
    // way. Enforced by the no-restricted-syntax guard in eslint.config.js.
    const [urlState, setUrlState] = useQueryStates({
        step: parseAsStringEnum<BridgeBankStep>(['verify', 'inputAmount', 'showDetails']),
        amount: parseAsString,
    })

    // Amount from URL
    const rawTokenAmount = urlState.amount ?? ''

    // Local UI state (not URL-appropriate - transient)
    const [showWarningModal, setShowWarningModal] = useState<boolean>(false)
    const [showKycModal, setShowKycModal] = useState<boolean>(false)
    const [showProvideEmail, setShowProvideEmail] = useState<boolean>(false)
    const { setError, error, setOnrampData, onrampData } = useOnrampFlow()
    // client-side amount validation renders as the field's own error, never in
    // the flow-level Callout (which keeps backend/API failures only)
    const [validationError, setValidationError] = useState<string>('')

    const { balance } = useWallet()
    const { user, fetchUser } = useAuth()
    const { createOnramp, isLoading: isCreatingOnramp } = useCreateOnramp()
    const submissionKey = useSubmissionKey()

    // inline sumsub kyc flow for bridge bank onramp
    // regionIntent is NOT passed here to avoid creating a backend record on mount.
    // intent is passed at call time, derived from the destination country
    // (e.g. /add-money/usa → NA → bridge-requirements).
    // EEA-uplift funnel events (PostHog): started on launch, completed on KYC
    // success. trackCompleted no-ops unless an uplift was started this session.
    const {
        trackStarted: trackUpliftStarted,
        trackCompleted: trackUpliftCompleted,
        reset: resetUpliftFunnel,
    } = useEeaUpliftFunnel('deposit')

    const sumsubFlow = useMultiPhaseKycFlow({
        // Fire completed at Sumsub approval (verification submitted), not at
        // end-of-flow — so it isn't lost if the user drops during the
        // post-approval ToS / preparing steps.
        onKycApproved: () => trackUpliftCompleted(),
        onKycSuccess: () => {
            setUrlState({ step: 'inputAmount' })
        },
        // Abandoned attempt: clear the pending start so a later unrelated KYC
        // success on this page can't mis-fire eea_uplift_completed.
        onManualClose: resetUpliftFunnel,
    })

    // read country from path params (web) or query params (native/capacitor)
    const selectedCountryPath = (params.country as string) || countryFromQuery || ''

    const selectedCountry = useMemo(() => {
        if (!selectedCountryPath) return null
        return countryData.find((country) => country.type === 'country' && country.path === selectedCountryPath)
    }, [selectedCountryPath])

    const onBack = useSafeBack(
        selectedCountryPath ? addMoneyCountryUrl(selectedCountryPath, native.isCapacitor) : '/add-money'
    )

    const nonEuroCurrency = countryCurrencyMappings.find(
        (currency) =>
            selectedCountryPath.toLowerCase() === currency.country.toLowerCase() ||
            currency.path?.toLowerCase() === selectedCountryPath.toLowerCase()
    )?.currencyCode

    // non-eur sepa countries that are currently experiencing issues
    const isNonEuroSepa = isNonEuroSepaCountry(nonEuroCurrency)

    // uk-specific check
    const isUK = isUKCountry(selectedCountryPath)

    // Country-scoped bank-channel readiness gate. The scope narrows to the
    // rail jurisdiction this page actually deposits into (PT/DE/FR/… → EU
    // SEPA; US → US ACH; MX → SPEI; etc.), so a stuck PENDING rail in an
    // unrelated jurisdiction (e.g. a ghost BANK_TRANSFER_AR row) can't keep
    // this page in a "Setting up your account…" wait loop. Unknown country
    // → undefined → falls back to channel-only filter.
    const router = useRouter()
    const { capabilities, gateFor, nextActions } = useCapabilities()
    const bankRegionIntent = useBankRegionIntent()
    const bankCountry = useMemo(() => railJurisdictionForBank(selectedCountry?.id), [selectedCountry?.id])
    const gate = useMemo(() => gateFor('deposit', { channel: 'bank', country: bankCountry }), [gateFor, bankCountry])
    // bridge re-verification ("we're reviewing your details") modal for the
    // waiting-on-provider gate — keeps the status poll alive + auto-dismisses.
    const pendingModal = useWaitingOnProviderModal(gate)
    // A ready bank rail can still carry a future-dated Bridge requirement (the
    // gate's `advisory`). The rail works until that date, so the deposit never
    // waits on it: inside the heads-up window the screen shows a notice, and the verification starts
    // from the Home and Accounts task cards (PendingVerificationTasks).
    const bankRequest = capabilities?.features?.bank?.informationRequest
    const advisoryDeadline = headsUpDeadline(
        gate.kind === 'ready'
            ? (gate.advisory?.effectiveDate ??
                  (bankRequest?.state === 'open' ? (bankRequest.deadline ?? undefined) : undefined))
            : undefined
    )
    const { guardWithTos, showBridgeTos, hideTos } = useTosGuard()
    const gateActions = useGateActions(sumsubFlow)

    // close kyc modal when sumsub sdk opens
    useEffect(() => {
        if (sumsubFlow.showWrapper) setShowKycModal(false)
    }, [sumsubFlow.showWrapper])

    useEffect(() => {
        fetchUser()
    }, []) // eslint-disable-line react-hooks/exhaustive-deps

    const peanutWalletBalance = useMemo(() => {
        return balance !== undefined ? formatUsdcBalance(balance) : ''
    }, [balance])

    const minimumAmount = useMemo(() => {
        if (!selectedCountry?.id) return 1
        return getMinimumAmount(selectedCountry.id)
    }, [selectedCountry?.id])

    // get local currency for the selected country (EUR, MXN, USD)
    const localCurrency = useMemo(() => {
        if (!selectedCountry?.id) return 'USD'
        return getCurrencyConfig(selectedCountry.id, 'onramp').currency.toUpperCase()
    }, [selectedCountry?.id])

    // deposit-side price (localCurrency per USD) for limits validation — deposits
    // execute at buy, so the USD equivalent must derive from buy, not the sell-side
    // display quote served by /fx/rate (useCurrency handles USD as 1:1)
    const {
        price: localPrice,
        isLoading: isRateLoading,
        isError: isRateError,
        refetch: refetchRate,
    } = useCurrency(localCurrency)

    // convert input amount to USD for limits validation
    // bridge limits are always in USD, but user inputs in local currency
    const usdEquivalent = useMemo(() => {
        if (!rawTokenAmount) return 0
        const numericAmount = parseFloat(rawTokenAmount.replace(/,/g, ''))
        if (isNaN(numericAmount)) return 0

        // for USD, no conversion needed
        if (localCurrency === 'USD') return numericAmount

        // convert local currency to USD at the deposit-executed (buy) side
        return localPrice && localPrice.buy > 0 ? numericAmount / localPrice.buy : 0
    }, [rawTokenAmount, localCurrency, localPrice])

    // validate against user's bridge limits
    // uses USD equivalent to correctly compare against USD-denominated limits
    const limitsValidation = useLimitsValidation({
        flowType: 'onramp',
        amount: usdEquivalent,
        currency: 'USD',
    })

    /*
     * One rule for where this flow belongs — see nextDepositStep. Runs on every
     * gate change rather than at entry only, so a bookmarked
     * `?step=inputAmount` cannot walk around verification-first, and a gate
     * that clears does not strand anyone on a requirement they have met.
     */
    useEffect(() => {
        if (user === null) return
        const step = nextDepositStep(urlState.step, gate.kind)
        if (step) setUrlState({ step })
    }, [user, urlState.step, setUrlState, gate.kind])

    const validateAmount = useCallback(
        (amountStr: string): boolean => {
            if (!amountStr) {
                setValidationError('')
                return true
            }
            const amount = Number(amountStr)
            if (!Number.isFinite(amount)) {
                setValidationError(t('errors.invalidNumber'))
                return false
            }
            if (amount && amount < minimumAmount) {
                setValidationError(t('errors.minimumDeposit', { amount: minimumAmount }))
                return false
            }
            setValidationError('')
            return true
        },
        [minimumAmount, t]
    )

    // Handle amount change - sync to URL state. The field reports the URL's own amount back, so a write that
    // changes nothing is skipped: arriving from a page that wrote `amount` just before (a pot's Add money), the
    // field first reads that page's amount, then this URL's, and writing each back swapped them for ever
    // (React error 185 on this page, Release 171 QA).
    const handleTokenAmountChange = useCallback(
        (value: string | undefined) => {
            const newAmount = value || null // null removes from URL
            void setUrlState((current) => (current.amount === newAmount ? {} : { amount: newAmount }))
        },
        [setUrlState]
    )

    // Validate amount when it changes. Editing the amount also clears any stale
    // flow error, as before the validation/flow split.
    useEffect(() => {
        setError({ showError: false, errorMessage: '' })
        validateAmount(rawTokenAmount)
    }, [rawTokenAmount, validateAmount, setError])

    const verifyEntry = useMemo(
        () => ({ intent: bankRegionIntent(selectedCountry), targetCountry: selectedCountry?.id }),
        [bankRegionIntent, selectedCountry]
    )
    const handleVerify = () => gateActions.verify(gate, { provider: 'BRIDGE', ...verifyEntry })

    const handleContactSupport = () => gateActions.contactSupport(gate)

    const handleAmountContinue = () => {
        if (!validateAmount(rawTokenAmount)) return

        if (gate.kind !== 'ready') {
            // capabilities still loading — silently no-op instead of flashing
            // a misleading needs_kyc modal.
            if (gate.kind === 'loading') return
            const remedy = gateRemedy(gate)
            /*
             * Every gate the user cannot act on: `waiting-on-provider` is bridge
             * re-reviewing submitted info (e.g. right after an eea uplift) and
             * `pending` is a rail still provisioning. Neither has anything for
             * the user to do, and the KYC modal below would invite both into
             * another Sumsub run. Show the pending modal instead of a dead
             * button, and re-arm the capability poller so we pick up bridge's
             * latest status live and it auto-dismisses when the gate clears.
             */
            if (remedy === 'wait') {
                pendingModal.open()
                return
            }
            if (remedy === 'information-request' && gate.kind === 'fixable-rejection' && gate.informationRequestId) {
                router.push(informationRequestHref(gate.informationRequestId))
                return
            }
            if (remedy === 'accept-tos') {
                guardWithTos()
            } else if (remedy === 'provide-email') {
                setShowProvideEmail(true)
            } else {
                // urgent (post-cliff) eea uplift lands here as a fixable-rejection —
                // fire the funnel event as this KYC modal opens.
                const upliftTrigger = upliftTriggerFromGate(gate)
                if (upliftTrigger) trackUpliftStarted(upliftTrigger)
                setShowKycModal(true)
            }
            return
        }

        posthog.capture(ANALYTICS_EVENTS.DEPOSIT_AMOUNT_ENTERED, {
            amount_usd: usdEquivalent,
            method_type: 'bank',
            country: selectedCountryPath,
        })
        setShowWarningModal(true)
    }

    const handleWarningConfirm = async () => {
        if (!selectedCountry) {
            setError({
                showError: true,
                errorMessage: t('errors.selectCountryFirst'),
            })
            return
        }

        setShowWarningModal(false)
        try {
            const onrampDataResponse = await createOnramp({
                amount: rawTokenAmount,
                country: selectedCountry,
                // the same amount and country re-confirmed after a failure
                // reuses the key, so the API returns the transfer it made
                // keyed on the amount as sent, so "100" and "100.0" are one submission
                idempotencyKey: submissionKey({
                    amount: Number(rawTokenAmount).toFixed(2),
                    country: selectedCountry.id,
                }),
            })
            setOnrampData(onrampDataResponse)

            if (onrampDataResponse.transferId) {
                posthog.capture(ANALYTICS_EVENTS.DEPOSIT_CONFIRMED, {
                    amount_usd: usdEquivalent,
                    method_type: 'bank',
                    country: selectedCountryPath,
                })
                setUrlState({ step: 'showDetails' })
            } else {
                setError({
                    showError: true,
                    errorMessage: t('errors.onrampDetails'),
                })
            }
        } catch (error) {
            setShowWarningModal(false)
            const isError = error instanceof Error
            const errorMessage = isError ? error.message : GENERIC_ONRAMP_ERROR
            posthog.capture(ANALYTICS_EVENTS.DEPOSIT_FAILED, {
                method_type: 'bank',
                // keep the distinct label for truly-unexpected non-Error throws
                error_message: isError ? errorMessage : 'Unknown error',
            })
            // show the caught message directly — createOnramp carries the specific
            // reason on the thrown Error, so we don't read any hook state here.
            setError({
                showError: true,
                errorMessage,
            })
        }
    }

    const handleWarningCancel = () => {
        setShowWarningModal(false)
    }

    // Redirect to inputAmount if showDetails is accessed without required data (deep link / back navigation)
    useEffect(() => {
        if (urlState.step === 'showDetails' && !onrampData?.transferId) {
            setUrlState({ step: 'inputAmount' })
        }
    }, [urlState.step, onrampData?.transferId, setUrlState])

    return {
        // url + entry state
        urlState,
        capabilities,
        nextActions,
        setUrlState,
        user,
        selectedCountry,
        onBack,
        // i18n
        t,
        tCommon,
        // gate + kyc
        gate,
        sumsubFlow,
        handleVerify,
        handleContactSupport,
        verifyEntry,
        pendingModal,
        advisoryDeadline,
        showBridgeTos,
        hideTos,
        resetUpliftFunnel,
        // amount step
        rawTokenAmount,
        handleTokenAmountChange,
        peanutWalletBalance,
        minimumAmount,
        validationError,
        limitsValidation,
        isNonEuroSepa,
        isUK,
        localCurrency,
        isRateLoading,
        isRateError,
        refetchRate,
        error,
        isCreatingOnramp,
        handleAmountContinue,
        // confirmation + details
        showWarningModal,
        handleWarningConfirm,
        handleWarningCancel,
        showKycModal,
        setShowKycModal,
        showProvideEmail,
        setShowProvideEmail,
        onrampData,
    }
}
