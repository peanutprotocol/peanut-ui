'use client'
// TODO(deposit-accounts, TASK-22756): fold Manteca AR/BR into the in-place
// deposit-accounts hub flow (?corridor=&step=) so Bridge corridors and Manteca
// share ONE residence gate and one back model. This interim patch adds the
// residence gate and return-to-hub only. Deliberate, tracked.
import { type FC, useEffect, useMemo, useRef, useState, useCallback } from 'react'
import MantecaDepositShareDetails from '@/components/AddMoney/components/MantecaDepositShareDetails'
import { useMantecaDepositPolling } from '@/components/AddMoney/hooks/useMantecaDepositPolling'
import { useOpenMantecaDeposit } from '@/components/AddMoney/hooks/useOpenMantecaDeposit'
import { Callout } from '@/components/0_Bruddle/Callout'
import { decimalCommaLocale } from '@/utils/amount-notation'
import { formatAmountNumber } from '@/utils/currency'
import InputAmountStep from '@/components/AddMoney/components/InputAmountStep'
import { ProviderFinePrint } from '@/components/Provider/ProviderFinePrint'
import { useParams } from 'next/navigation'
import { useReturnTo, useSafeBack } from '@/hooks/useSafeBack'
import { countryData } from '@/components/AddMoney/consts'
import { type MantecaDepositResponseData } from '@/types/manteca.types'
import { useCurrency } from '@/hooks/useCurrency'
import { mantecaApi } from '@/services/manteca'
import { MantecaDepositOutcomeUnknownError, isDepositOutcomeUnknown } from '@/services/manteca-deposit'
import { parseUnits } from 'viem'
import { useQueryClient } from '@tanstack/react-query'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useVerification } from '@/hooks/useVerification'
import { deriveProviderRejection } from '@/utils/provider-rejection.utils'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { InitiateKycModal } from '@/components/Kyc/InitiateKycModal'
import ProvideEmailStep from '@/components/Kyc/ProvideEmailStep'
import { MIN_MANTECA_DEPOSIT_AMOUNT } from '@/constants/payment.consts'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { TRANSACTIONS } from '@/constants/query.consts'
import { useQueryStates, parseAsString, parseAsStringEnum } from 'nuqs'
import { useLimitsValidation } from '@/features/limits/hooks/useLimitsValidation'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useLocale, useTranslations } from 'next-intl'
import { useBankEntryFor } from '@/hooks/useBankRows'
import { entryAction, isLocalResidenceRefusal, isMantecaAccountClosed, refusalOf } from '@/features/kyc-features/report'
import { useAuth } from '@/context/authContext'
import { ResidenceRequiredScreen } from '@/features/deposit-accounts/components/ResidenceRequiredScreen'
import { readReturnTo, originPastHubs } from '@/utils/return-to.utils'
import { API_ERROR_CODES, apiErrorFundOrigin, apiErrorLimit, wireErrorCode } from '@/services/api-error'
import { useMantecaLimitIncrease } from '@/hooks/useMantecaLimitIncrease'
import { useVerificationDrawer } from '@/features/verification/verificationDrawerParams'
import { isPeriodLimitConstraint } from '@/features/limits/providerLimits'
import { parseFiniteNumber } from '@/lib/money'
import { MantecaAccountUnavailable } from '@/components/Common/MantecaAccountUnavailable'
import { useModalsContext } from '@/context/ModalsContext'
import { KycFailedModal } from '@/components/Kyc/modals/KycFailedModal'
import { kycFeatureRefusalCopy } from '@/utils/kyc-feature-outcome.utils'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import NavHeader from '@/components/Global/NavHeader'
import ActionModal from '@/components/Global/ActionModal'
import ProcessingScreen from '@/components/Global/ProcessingScreen'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Button } from '@/components/0_Bruddle/Button'
import { saveLastDepositMethod } from '@/features/add-money/lastUsedAddMethod'
import { useFriendlyError } from '@/hooks/useFriendlyError'
import {
    clearCachedMantecaDeposit,
    readCachedMantecaDeposit,
    writeCachedMantecaDeposit,
} from '@/components/AddMoney/utils/mantecaOpenDepositCache'

// Step type for URL state
type MantecaStep = 'inputAmount' | 'depositDetails'

// Currency denomination type for URL state
type CurrencyDenomination = 'USD' | 'ARS' | 'BRL' | 'MXN' | 'EUR'

const MantecaAddMoneyFlow: FC<{ searchParams: Pick<URLSearchParams, 'get'> }> = ({ searchParams }) => {
    const params = useParams()
    const queryClient = useQueryClient()
    const t = useTranslations('addMoney')
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const tErrors = useTranslations('errors')
    const toFriendlyError = useFriendlyError()
    const tKyc = useTranslations('kyc')
    const tIdentity = useTranslations('identity')
    const { openSupportWithMessage, setIsSupportModalOpen } = useModalsContext()
    const { user, fetchUser } = useAuth()
    const userId = user?.user.userId

    // URL state - persisted in query params
    // Example: /add-money/argentina/manteca?step=inputAmount&amount=100&currency=ARS
    // The `amount` is stored in whatever denomination `currency` specifies.
    // history stays at the nuqs default ('replace'): `amount` is rewritten on every
    // keystroke, so 'push' would stack a browser-history entry per character and the
    // NavHeader back button (useSafeBack → router.back()) would only step through stale
    // amounts of this same screen instead of leaving it. The URL stays shareable either
    // way. Enforced by the no-restricted-syntax guard in eslint.config.js.
    const [urlState, setUrlState] = useQueryStates({
        step: parseAsStringEnum<MantecaStep>(['inputAmount', 'depositDetails']),
        amount: parseAsString,
        currency: parseAsStringEnum<CurrencyDenomination>(['USD', 'ARS', 'BRL', 'MXN', 'EUR']),
    })

    // Derive state from URL (with defaults)
    const step: MantecaStep = urlState.step ?? 'inputAmount'
    // Amount from URL - this is in the denomination specified by `currency`
    const displayedAmount = urlState.amount ?? ''

    // Local UI state for tracking both amounts (needed for API call and validation)
    const [usdAmount, setUsdAmount] = useState<string>('')

    // Other local UI state (not URL-appropriate - transient or API responses)
    const [isCreatingDeposit, setIsCreatingDeposit] = useState(false)
    // Each POST makes a Manteca order. State updates only on the next render, so a burst of taps
    // read it as false and each sent one; the ref holds from the first tap (Release 171 chaos test).
    const depositInFlightRef = useRef(false)
    // a create whose outcome is unknown, and whose open-order lookup failed: ask again before the next create
    const recheckOpenOrderRef = useRef(false)
    // flow-level failures (API/provider) — rendered in the Callout
    const [error, setError] = useState<string | null>(null)
    // set when a 422 MANTECA_FUND_ORIGIN_REQUIRED refusal can open the in-app limit-increase drawer
    const [fundOriginGeo, setFundOriginGeo] = useState<'AR' | 'BR' | null>(null)
    // client-side minimum-amount validation — rendered as the field's own error
    const [validationError, setValidationError] = useState<string | null>(null)
    const [depositDetails, setDepositDetails] = useState<MantecaDepositResponseData>()
    const [confirmReplaceOpenOrder, setConfirmReplaceOpenOrder] = useState(false)
    const didAutoResumeRef = useRef(false)

    // path params (web) or query params (native static export)
    const selectedCountryPath = (params.country as string) || searchParams.get('country') || ''
    const selectedCountry = useMemo(() => {
        return countryData.find((country) => country.type === 'country' && country.path === selectedCountryPath)
    }, [selectedCountryPath])
    // Default the input denomination to the local currency (like withdraw) — the user
    // pays the bank/QR in ARS/BRL, and a USD-first input causes wrong-amount deposits.
    // USD stays one toggle away and sticks via the URL param.
    const currentDenomination: CurrencyDenomination =
        urlState.currency ?? (selectedCountry?.currency as CurrencyDenomination) ?? 'USD'
    // Back leaves to the origin the caller stated (the hub sets `returnTo`), and
    // otherwise to the hub itself — not the bare `/add-money/argentina` amount
    // route the user never knowingly opened.
    const onBack = useSafeBack(readReturnTo(searchParams) ?? '/add-money?method=bank')
    // Done after the pesos arrived, and "I've sent the transfer", never reopen a hub: the origin past the Add money hubs, or Home
    const leaveToOrigin = useReturnTo(originPastHubs(readReturnTo(searchParams), ['/add-money']) ?? '/home')
    // Argentina's Manteca top-up mints a CVU per deposit, and Manteca rejects a
    // non-resident only after amount + KYC. The API's answer for this country's
    // account comes first: a closure by Manteca, or an account the residence
    // does not get (B5). Brazil's Pix lives on /add-money/pix.
    const bankEntryFor = useBankEntryFor()
    const residenceGatedCountry = selectedCountry?.id === 'AR' ? 'AR' : null
    // an ARS transfer Manteca let lapse unpaid: the details screen says so and offers a new one
    const arsDeposit = residenceGatedCountry && step === 'depositDetails' ? depositDetails : undefined
    const { status: arsDepositStatus } = useMantecaDepositPolling(arsDeposit?.id, () => {
        saveLastDepositMethod('ars')
        void queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
        // COMPLETED means Manteca sent the USDC to the wallet; the success view says the balance has it
        void queryClient.invalidateQueries({ queryKey: ['balance'] })
    })
    const localAccount = residenceGatedCountry ? bankEntryFor('ars') : null
    const accountRejected = isMantecaAccountClosed(localAccount ?? undefined)
    const refusal = refusalOf(localAccount ?? undefined)
    const requiresResidenceGate = isLocalResidenceRefusal(refusal)
    // The pool→full upgrade gate asks "did the user clear ID verification?",
    // not "do they have an enabled rail elsewhere?" — read the identity
    // signal directly (Sumsub-cleared the human) instead of the old
    // rail-approval proxy. Same fix-pattern as Profile/ProfileEdit.
    const { rails, nextActions, isLoading: areCapabilitiesLoading } = useCapabilities()
    const { identityVerified: isUserIdentityVerified, canUse } = useVerification()
    const mantecaRejection = useMemo(
        () =>
            deriveProviderRejection(
                residenceGatedCountry
                    ? rails.filter(
                          (rail) => rail.channel === 'bank' && rail.country.toUpperCase() === residenceGatedCountry
                      )
                    : rails,
                'MANTECA',
                nextActions
            ),
        [rails, residenceGatedCountry, nextActions]
    )
    // Manteca parked the account for a missing email (api resolver `email_required`): saving one
    // resubmits it, so the drawer asks for the email instead of sending the user to support (TASK-25345).
    const emailRequired =
        localAccount?.state === 'action_required' && entryAction(localAccount, nextActions)?.kind === 'provide-email'
    const currencyData = useCurrency(selectedCountry?.currency ?? 'ARS')
    // inline sumsub kyc flow for manteca users who need LATAM verification
    // regionIntent is NOT passed here to avoid creating a backend record on mount.
    // intent is passed at call time: handleInitiateKyc('LATAM')
    const sumsubFlow = useMultiPhaseKycFlow({})
    const [showKycModal, setShowKycModal] = useState(false)
    // Dismissing the gate must not re-open it on the next render — same
    // one-shot prompt contract as QrPayKycGateView's kycPromptDismissed.
    const [kycGateDismissed, setKycGateDismissed] = useState(false)
    const mountedRef = useRef(true)
    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])
    const isUserMantecaKycApprovedForCountry = selectedCountry ? canUse('deposit', selectedCountry.id) : false
    // Fetch the open deposit on inputAmount AND on depositDetails when local state was lost
    // (Android WebView reload or ?step=depositDetails reminder deep-link).
    const shouldLookupOpenDeposit =
        !!residenceGatedCountry &&
        isUserMantecaKycApprovedForCountry &&
        (step === 'inputAmount' || (step === 'depositDetails' && !depositDetails))
    const {
        order: openDeposit,
        unsettled: openDepositUnsettled,
        hasError: openDepositError,
        retry: retryOpenDeposit,
    } = useOpenMantecaDeposit(selectedCountry?.currency, shouldLookupOpenDeposit)

    // Drop in-memory deposit instructions if the signed-in account changes in the same tab.
    const prevUserIdRef = useRef<string | undefined>(userId)
    useEffect(() => {
        if (prevUserIdRef.current !== userId) {
            prevUserIdRef.current = userId
            setDepositDetails(undefined)
            setConfirmReplaceOpenOrder(false)
            didAutoResumeRef.current = false
        }
    }, [userId])

    // Persist active depositDetails in sessionStorage (scoped by userId + currency + orderId);
    // clear once completed, expired, or failed.
    useEffect(() => {
        if (!userId || !selectedCountry?.currency) return
        if (
            depositDetails &&
            arsDepositStatus !== 'expired' &&
            arsDepositStatus !== 'completed' &&
            arsDepositStatus !== 'failed'
        ) {
            writeCachedMantecaDeposit(userId, selectedCountry.currency, depositDetails)
        } else if (
            arsDepositStatus === 'expired' ||
            arsDepositStatus === 'completed' ||
            arsDepositStatus === 'failed'
        ) {
            clearCachedMantecaDeposit(userId, selectedCountry.currency)
        }
    }, [userId, selectedCountry?.currency, depositDetails, arsDepositStatus])

    // Auto-resume an active open ARS order ONLY after the authenticated open-order lookup
    // returns it (so account switches and remote replacements never show stale cached instructions).
    useEffect(() => {
        // an amount, typed or prefilled, means the user is editing: clearing it must not open the old order
        if (step === 'inputAmount' && urlState.amount) didAutoResumeRef.current = true
        if (!openDeposit) return
        if (step === 'depositDetails' && !depositDetails) {
            const cachedMatch = readCachedMantecaDeposit(userId, selectedCountry?.currency, openDeposit.id)
            const resolved = cachedMatch ?? openDeposit
            writeCachedMantecaDeposit(userId, selectedCountry?.currency, resolved)
            setDepositDetails(resolved)
            return
        }
        if (step === 'inputAmount' && !didAutoResumeRef.current) {
            didAutoResumeRef.current = true
            setDepositDetails(openDeposit)
            void setUrlState({ step: 'depositDetails', amount: null })
        }
    }, [openDeposit, step, depositDetails, userId, selectedCountry?.currency, urlState.amount, setUrlState])

    const showOpenDeposit = useCallback(() => {
        if (!openDeposit) return
        setConfirmReplaceOpenOrder(false)
        setDepositDetails(openDeposit)
        void setUrlState({ step: 'depositDetails', amount: null })
    }, [openDeposit, setUrlState])

    // The gate comes before the amount: a user who cannot deposit should learn it
    // on arrival, not after typing a number. The amount screen stays mounted
    // underneath, so dismissing the drawer shows what Continue is waiting on.
    // Wait for capabilities first — opening while they load flashes the gate at a
    // verified user.
    useEffect(() => {
        // a non-resident sees the residence screen, not the KYC gate — Manteca
        // would reject the verification anyway
        if (localAccount?.state === 'refused') return
        if (accountRejected) return
        if (areCapabilitiesLoading) return
        if (isUserMantecaKycApprovedForCountry) return
        if (kycGateDismissed) return
        setShowKycModal(true)
    }, [
        localAccount?.state,
        accountRejected,
        areCapabilitiesLoading,
        isUserMantecaKycApprovedForCountry,
        kycGateDismissed,
    ])

    // validates deposit amount against user's limits
    // currency comes from country config - hook normalizes it internally
    const limitsValidation = useLimitsValidation({
        flowType: 'onramp',
        amount: usdAmount,
        localAmount:
            selectedCountry?.currency && currentDenomination === selectedCountry.currency ? displayedAmount : undefined,
        currency: selectedCountry?.currency,
        exchangeRate: currencyData.price?.buy,
    })
    const mantecaGeo = selectedCountry?.id === 'AR' ? 'AR' : selectedCountry?.id === 'BR' ? 'BR' : null
    const limitIncrease = useMantecaLimitIncrease({
        geo: mantecaGeo,
        enabled: !!mantecaGeo && !limitsValidation.servedByAvenia,
    })
    const { openLimitIncrease } = useVerificationDrawer()
    const tLimits = useTranslations('limits')

    // Validate USD amount (min check only - max is handled by limits validation)
    useEffect(() => {
        // if user hasn't entered any amount yet, don't show error
        if (!displayedAmount || displayedAmount === '0') {
            setValidationError(null)
            return
        }

        // user has entered something - validate the USD equivalent
        // if USD amount is effectively zero or too small, show minimum error
        if (!usdAmount || usdAmount === '0.00') {
            setValidationError(t('manteca.minDepositAmount', { amount: MIN_MANTECA_DEPOSIT_AMOUNT }))
            return
        }

        const paymentAmount = parseUnits(usdAmount, PEANUT_WALLET_TOKEN_DECIMALS)
        if (paymentAmount < parseUnits(MIN_MANTECA_DEPOSIT_AMOUNT.toString(), PEANUT_WALLET_TOKEN_DECIMALS)) {
            setValidationError(t('manteca.minDepositAmount', { amount: MIN_MANTECA_DEPOSIT_AMOUNT }))
        } else {
            setValidationError(null)
        }
    }, [usdAmount, displayedAmount, t])

    // Invalidate transactions query when entering deposit details step
    useEffect(() => {
        if (step === 'depositDetails') {
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
        }
    }, [step, queryClient])

    // Handle displayed amount change - save to URL
    // This is called by AmountInput with the currently DISPLAYED value
    const handleDisplayedAmountChange = useCallback(
        (value: string) => {
            setUrlState({ amount: value || null }) // null removes from URL
        },
        [setUrlState]
    )

    // Handle USD amount change (secondary in AmountInput)
    const handleUsdAmountChange = useCallback((value: string) => {
        setUsdAmount(value)
    }, [])

    // Handle currency denomination change - sync to URL state.
    // AmountInput reports the DISPLAY symbol ('R$', 'ARS', 'USD'); the URL enum stores
    // ISO codes, so map anything that isn't USD back to the country's currency code —
    // otherwise Brazil writes ?currency=R$ which the enum parser silently rejects.
    const handleDenominationChange = useCallback(
        (value: string) => {
            const code = value === 'USD' ? 'USD' : (selectedCountry?.currency ?? value)
            setUrlState({ currency: code as CurrencyDenomination })
        },
        [setUrlState, selectedCountry?.currency]
    )

    const closeKycModal = useCallback(() => {
        setShowKycModal(false)
        setKycGateDismissed(true)
    }, [])

    useEffect(() => {
        if (showKycModal && sumsubFlow.isModalOpen) closeKycModal()
    }, [showKycModal, sumsubFlow.isModalOpen, closeKycModal])

    // the refreshed report then shows MantecaAccountUnavailable in place of the amount
    const captureAccountRejected = useCallback(() => {
        posthog.capture(ANALYTICS_EVENTS.DEPOSIT_SUBMIT_BLOCKED, {
            method_type: 'manteca',
            country: selectedCountryPath,
            reason: 'account_rejected',
        })
    }, [selectedCountryPath])

    const executeAmountSubmit = useCallback(
        async (skipReplaceConfirm = false) => {
            if (!selectedCountry?.currency) return
            if (depositInFlightRef.current) return
            if (accountRejected) return

            if (!isUserMantecaKycApprovedForCountry) {
                posthog.capture(ANALYTICS_EVENTS.DEPOSIT_SUBMIT_BLOCKED, {
                    method_type: 'manteca',
                    country: selectedCountryPath,
                    reason: 'verification_required',
                })
                setShowKycModal(true)
                return
            }

            // Creating a new order cancels the active open order on Manteca. Ask for explicit
            // confirmation instead of silently minting a new CVU and invalidating the old one.
            if (!skipReplaceConfirm && openDeposit) {
                setConfirmReplaceOpenOrder(true)
                return
            }

            depositInFlightRef.current = true
            try {
                setError(null)
                setFundOriginGeo(null)
                setIsCreatingDeposit(true)

                posthog.capture(ANALYTICS_EVENTS.DEPOSIT_AMOUNT_ENTERED, {
                    amount_usd: usdAmount,
                    method_type: 'manteca',
                    country: selectedCountryPath,
                    denomination: currentDenomination,
                })

                // A new order makes Manteca cancel the open one, which may already be paid. While the lookup
                // has no answer (pending, failed, or after a create whose outcome is unknown), ask again first:
                // show an open order, and create one only on an explicit "none".
                if (openDepositUnsettled || recheckOpenOrderRef.current) {
                    const open = await mantecaApi.getOpenDeposit(selectedCountry.currency)
                    if (!mountedRef.current) return
                    if (open.data) {
                        recheckOpenOrderRef.current = false
                        queryClient.setQueryData(['manteca-open-deposit', selectedCountry.currency], {
                            data: open.data,
                        })
                        setDepositDetails(open.data)
                        setUrlState({ step: 'depositDetails', amount: null })
                        return
                    }
                    if (open.error) {
                        posthog.capture(ANALYTICS_EVENTS.DEPOSIT_FAILED, {
                            method_type: 'manteca',
                            country: selectedCountryPath,
                            error_message: 'open_order_unknown',
                        })
                        setError(toFriendlyError(new Error(open.error)))
                        return
                    }
                    recheckOpenOrderRef.current = false
                }

                const isUsdDenominated = currentDenomination === 'USD'
                // Use the displayed amount for the API call
                const amount = displayedAmount
                const depositData = await mantecaApi.deposit({
                    amount: amount!,
                    isUsdDenominated,
                    currency: selectedCountry.currency,
                })
                if (!mountedRef.current) return
                posthog.capture(ANALYTICS_EVENTS.DEPOSIT_CONFIRMED, {
                    amount_usd: usdAmount,
                    method_type: 'manteca',
                    country: selectedCountryPath,
                })
                writeCachedMantecaDeposit(userId, selectedCountry.currency, depositData)
                queryClient.setQueryData(['manteca-open-deposit', selectedCountry.currency], {
                    data: depositData,
                })
                setDepositDetails(depositData)
                setUrlState({ step: 'depositDetails' })
            } catch (error) {
                if (!mountedRef.current) return
                // The create may have opened the order (an unreadable 200, a timeout, a transport failure, a 5xx).
                // Show the open order if there is one; never create a second one blind (Manteca would cancel the
                // first). Until a lookup answers, the next tap asks again before it creates anything.
                if (isDepositOutcomeUnknown(error)) {
                    const open = await mantecaApi.getOpenDeposit(selectedCountry.currency)
                    if (!mountedRef.current) return
                    if (open.data) {
                        posthog.capture(ANALYTICS_EVENTS.DEPOSIT_CONFIRMED, {
                            amount_usd: usdAmount,
                            method_type: 'manteca',
                            country: selectedCountryPath,
                        })
                        writeCachedMantecaDeposit(userId, selectedCountry.currency, open.data)
                        queryClient.setQueryData(['manteca-open-deposit', selectedCountry.currency], {
                            data: open.data,
                        })
                        setDepositDetails(open.data)
                        setUrlState({ step: 'depositDetails' })
                        return
                    }
                    void queryClient.invalidateQueries({
                        queryKey: ['manteca-open-deposit', selectedCountry.currency],
                    })
                    recheckOpenOrderRef.current = !!open.error
                    console.error('Manteca deposit outcome unknown:', error)
                    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_FAILED, {
                        method_type: 'manteca',
                        country: selectedCountryPath,
                        error_message: error instanceof Error ? error.message : String(error),
                    })
                    setError(
                        error instanceof MantecaDepositOutcomeUnknownError
                            ? t('manteca.orderFailedDescription')
                            : toFriendlyError(error)
                    )
                    return
                }
                const code = wireErrorCode(error)
                if (code === API_ERROR_CODES.MANTECA_ACCOUNT_REJECTED) {
                    captureAccountRejected()
                    setShowKycModal(false)
                    // The API's report now carries the closure; re-read it so this and every later visit say so.
                    await fetchUser()
                    return
                }
                // the raw text goes to the console (and Sentry) and analytics; the user reads friendly copy
                console.error('Manteca deposit failed:', error)
                posthog.capture(ANALYTICS_EVENTS.DEPOSIT_FAILED, {
                    method_type: 'manteca',
                    country: selectedCountryPath,
                    error_message:
                        code === API_ERROR_CODES.MANTECA_FUND_ORIGIN_REQUIRED
                            ? API_ERROR_CODES.MANTECA_FUND_ORIGIN_REQUIRED
                            : error instanceof Error
                              ? error.message
                              : String(error),
                })
                if (code === API_ERROR_CODES.MANTECA_FUND_ORIGIN_REQUIRED) {
                    const fundOrigin = apiErrorFundOrigin(error)
                    const targetGeo = fundOrigin?.geo ?? mantecaGeo
                    const canUpload = !!targetGeo && (fundOrigin?.canRequestLimitIncrease || limitIncrease.canRequest)
                    if (canUpload) setFundOriginGeo(targetGeo)
                    if (fundOrigin?.allOperationsBlocked) {
                        setError(canUpload ? t('manteca.fundOriginAllBlocked') : tErrors('providerRejected'))
                        return
                    }
                    // with the upload link under it, the message must not send the user to support
                    const noAmountCopy = canUpload ? t('manteca.fundOriginUpload') : toFriendlyError(error)
                    const limit = apiErrorLimit(error)
                    const limitValue = limit ? parseFiniteNumber(limit.amount) : null
                    // Never show a fallback currency like USDT when the user typed ARS or BRL.
                    const matchesDepositCurrency =
                        !!limit && limit.currency.toUpperCase() === selectedCountry.currency.toUpperCase()
                    if (limit && limitValue !== null && matchesDepositCurrency) {
                        if (limitValue <= 0) {
                            setError(
                                t(
                                    canUpload
                                        ? 'manteca.fundOriginLimitReachedUpload'
                                        : 'manteca.fundOriginLimitReached',
                                    {
                                        currency: limit.currency,
                                    }
                                )
                            )
                        } else {
                            // written like the amount field above it: 1.500.000, not 1,500,000
                            const formatted = formatAmountNumber(
                                limitValue,
                                2,
                                2,
                                decimalCommaLocale(limit.currency.toUpperCase()) ?? locale
                            )
                            setError(
                                formatted !== '—'
                                    ? t(canUpload ? 'manteca.fundOriginLimitUpload' : 'manteca.fundOriginLimit', {
                                          currency: limit.currency,
                                          amount: formatted,
                                      })
                                    : noAmountCopy
                            )
                        }
                    } else {
                        setError(noAmountCopy)
                    }
                    return
                }
                setError(
                    code === API_ERROR_CODES.PROVIDER_REJECTED ? tErrors('providerRejected') : toFriendlyError(error)
                )
            } finally {
                depositInFlightRef.current = false
                setIsCreatingDeposit(false)
            }
        },
        [
            currentDenomination,
            selectedCountry,
            userId,
            displayedAmount,
            isUserMantecaKycApprovedForCountry,
            accountRejected,
            setUrlState,
            usdAmount,
            selectedCountryPath,
            tErrors,
            toFriendlyError,
            fetchUser,
            captureAccountRejected,
            openDeposit,
            openDepositUnsettled,
            queryClient,
            locale,
            t,
            mantecaGeo,
            limitIncrease.canRequest,
        ]
    )

    const handleAmountSubmit = useCallback(() => {
        void executeAmountSubmit(false)
    }, [executeAmountSubmit])

    const handleConfirmReplaceOpenOrder = useCallback(() => {
        setConfirmReplaceOpenOrder(false)
        clearCachedMantecaDeposit(userId, selectedCountry?.currency)
        void executeAmountSubmit(true)
    }, [executeAmountSubmit, userId, selectedCountry?.currency])

    // Redirect to inputAmount if depositDetails is accessed without required data,
    // ONLY after the authenticated open-deposit lookup has settled with no active order.
    useEffect(() => {
        if (step !== 'depositDetails' || depositDetails) return
        if (shouldLookupOpenDeposit && (openDepositUnsettled || openDeposit)) return
        clearCachedMantecaDeposit(userId, selectedCountry?.currency)
        setUrlState({ step: 'inputAmount' })
    }, [
        step,
        depositDetails,
        userId,
        selectedCountry?.currency,
        shouldLookupOpenDeposit,
        openDepositUnsettled,
        openDeposit,
        setUrlState,
    ])

    if (!selectedCountry) return null

    if (accountRejected) {
        return (
            <MantecaAccountUnavailable
                title={t('title')}
                onBack={onBack}
                countryCode={selectedCountry?.id}
                onSupport={() => openSupportWithMessage(tErrors('mantecaAccountRejected'))}
            />
        )
    }

    // A non-resident cannot open the Manteca top-up, so the rule comes before
    // the amount screen and the KYC drawer — with a back to the hub, and the
    // QR route that still works from any balance.
    if (residenceGatedCountry && requiresResidenceGate) {
        if (areCapabilitiesLoading) return null
        return (
            <ResidenceRequiredScreen
                residenceIso2={residenceGatedCountry}
                qrPayHref="/qr-pay"
                returnTo="/add-money?method=bank"
                onBack={onBack}
            />
        )
    }

    // A refused account cannot accept an amount. Its own action explains the
    // identity decision or starts the replacement; support cases stay with support.
    if (localAccount?.state === 'refused') {
        if (areCapabilitiesLoading) return null
        if (localAccount.action === 'identity') {
            return (
                <>
                    <NavHeader title={t('title')} onPrev={onBack} />
                    <KycFailedModal visible onClose={onBack} onRetry={onBack} isTerminal />
                </>
            )
        }
        const action = nextActions.find((candidate) => candidate.key === localAccount.action)
        if (localAccount.action === 'restart-identity' || action?.kind === 'restart-identity') {
            return (
                <>
                    <NavHeader title={t('title')} onPrev={onBack} />
                    <InitiateKycModal
                        visible
                        variant="restart_identity"
                        reasonCode={refusal}
                        onClose={onBack}
                        onVerify={() => void sumsubFlow.handleRestartIdentity()}
                        isLoading={sumsubFlow.isLoading}
                        error={sumsubFlow.error}
                    />
                    <SumsubKycModals flow={sumsubFlow} />
                </>
            )
        }
        const reasonKey = reasonCodeKey(refusal)
        const description = reasonKey
            ? tIdentity(reasonKey)
            : tKyc(kycFeatureRefusalCopy(refusal), { feature: tKyc('documents.local') })
        return (
            <MantecaAccountUnavailable
                title={t('title')}
                description={description}
                onBack={onBack}
                onSupport={() => setIsSupportModalOpen(true)}
            />
        )
    }

    if (step === 'inputAmount') {
        // A document Manteca asks for takes the page, as on the bank Add money screen: nothing on
        // the amount step works until it is uploaded, so a drawer over it would sit on a dead screen.
        const documentRequest = showKycModal && !emailRequired && mantecaRejection.state === 'fixable'
        return (
            <>
                {emailRequired && (
                    <ProvideEmailStep visible={showKycModal} onComplete={closeKycModal} onSkip={closeKycModal} />
                )}
                <InitiateKycModal
                    presentation={documentRequest ? 'page' : 'modal'}
                    navTitle={documentRequest ? t('title') : undefined}
                    onBack={documentRequest ? onBack : undefined}
                    onContactSupport={documentRequest ? () => setIsSupportModalOpen(true) : undefined}
                    cooldownActive={!!sumsubFlow.errorCooldown}
                    prepPath="extended"
                    taxIdCountry={residenceGatedCountry ?? undefined}
                    visible={showKycModal && !emailRequired}
                    onClose={closeKycModal}
                    onVerify={async () => {
                        if (mantecaRejection.state === 'blocked') {
                            // blocked users cannot self-heal — route to in-app support drawer (web & native)
                            openSupportWithMessage(mantecaRejection.userMessage ?? t('title'))
                            closeKycModal()
                            return
                        }
                        if (mantecaRejection.state === 'restart-identity') {
                            const opened = await sumsubFlow.handleRestartIdentity()
                            if (opened) closeKycModal()
                        } else if (mantecaRejection.state === 'fixable') {
                            const opened = await sumsubFlow.handleFixableRejection(mantecaRejection)
                            if (opened) closeKycModal()
                        } else {
                            const opened = await sumsubFlow.handleInitiateKyc(
                                'LATAM',
                                undefined,
                                true,
                                selectedCountry?.id
                            )
                            if (opened) closeKycModal()
                        }
                    }}
                    isLoading={sumsubFlow.isLoading}
                    error={sumsubFlow.error}
                    variant={
                        mantecaRejection.state === 'blocked'
                            ? 'blocked'
                            : mantecaRejection.state === 'restart-identity'
                              ? 'restart_identity'
                              : mantecaRejection.state === 'fixable'
                                ? 'provider_rejection'
                                : isUserIdentityVerified
                                  ? 'cross_region'
                                  : // not verified yet, and we know which country they came for:
                                    // what they unlock is that country's transfers and payments
                                    'country_payments'
                    }
                    providerMessage={mantecaRejection.userMessage ?? undefined}
                    reasonCode={mantecaRejection.reasonCode ?? undefined}
                    verifyEntry={{ intent: 'LATAM', targetCountry: selectedCountry?.id }}
                />
                <SumsubKycModals flow={sumsubFlow} onCooldownClose={closeKycModal} />
                {openDeposit && (
                    <ActionModal
                        visible={confirmReplaceOpenOrder}
                        onClose={() => setConfirmReplaceOpenOrder(false)}
                        tone="error"
                        title={t('manteca.replaceOpenTitle')}
                        description={t('manteca.replaceOpenDescription', {
                            currency: openDeposit.stages['1'].asset,
                            amount: formatAmountNumber(openDeposit.stages['1'].thresholdAmount, 2, 2, locale),
                        })}
                        ctas={[
                            {
                                text: t('manteca.replaceOpenConfirm'),
                                variant: 'primary',
                                onClick: handleConfirmReplaceOpenOrder,
                            },
                        ]}
                        tertiaryCta={{
                            text: t('manteca.openTransferCta'),
                            onClick: showOpenDeposit,
                        }}
                    />
                )}
                {!documentRequest && (
                    <InputAmountStep
                        tokenAmount={displayedAmount}
                        setTokenAmount={handleUsdAmountChange}
                        onSubmit={handleAmountSubmit}
                        isLoading={isCreatingDeposit}
                        error={error || sumsubFlow.error}
                        validationError={validationError}
                        currencyData={currencyData}
                        setCurrentDenomination={handleDenominationChange}
                        initialDenomination={currentDenomination}
                        setDisplayedAmount={handleDisplayedAmountChange}
                        limitsValidation={limitsValidation}
                        limitsCurrency={limitsValidation.currency}
                        onIncreaseLimits={
                            isPeriodLimitConstraint(limitsValidation) &&
                            limitIncrease.canRequest &&
                            limitsValidation.isMantecaUser &&
                            mantecaGeo
                                ? () =>
                                      void openLimitIncrease(
                                          mantecaGeo,
                                          limitsValidation.isBlocking ? 'cap_block' : 'close_to_limit'
                                      )
                                : undefined
                        }
                        flowErrorAction={
                            fundOriginGeo
                                ? {
                                      label: tLimits('increase.cta'),
                                      onClick: () => void openLimitIncrease(fundOriginGeo, 'uif_block'),
                                  }
                                : undefined
                        }
                        onBack={onBack}
                        maintenanceBanner={
                            openDeposit && (
                                <Callout
                                    priority="info"
                                    title={t('manteca.openTransferTitle')}
                                    ctas={[{ label: t('manteca.openTransferCta'), onClick: showOpenDeposit }]}
                                    data-testid="open-deposit-callout"
                                >
                                    {t('manteca.openTransferDescription', {
                                        currency: openDeposit.stages['1'].asset,
                                        amount: formatAmountNumber(
                                            openDeposit.stages['1'].thresholdAmount,
                                            2,
                                            2,
                                            locale
                                        ),
                                    })}
                                </Callout>
                            )
                        }
                        // the order behind the bank details lives 30 minutes: say so before the amount is typed.
                        // an open order already has its own callout on top, so one callout shows at a time (Kush, 28 Nov)
                        details={
                            residenceGatedCountry &&
                            !openDeposit &&
                            !limitsValidation.isBlocking && (
                                <Callout priority="info">{t('manteca.detailsComeNext')}</Callout>
                            )
                        }
                        providerFinePrint={residenceGatedCountry && <ProviderFinePrint providerId="manteca-ar" />}
                        // The CBU and alias are minted per order and expire, so none can show before the amount.
                        // The button names what it leads to: replays showed users leaving here, not knowing (TASK-25101).
                        submitLabel={residenceGatedCountry ? t('manteca.seeTransferDetails') : undefined}
                    />
                )}
            </>
        )
    }

    if (step === 'depositDetails') {
        // Wait for open-order lookup on Android WebView reload or ?step=depositDetails deep-link
        if (!depositDetails) {
            if (shouldLookupOpenDeposit && openDepositError) {
                return (
                    <PageStack>
                        <NavHeader title={t('title')} onPrev={onBack} />
                        <PageStack.Center className="items-center text-center">
                            <IconBubble icon="alert" size="l" color="yellow" />
                            <TitleBlock
                                align="center"
                                title={t('manteca.orderCheckFailedTitle')}
                                description={t('manteca.orderCheckFailedDescription')}
                            />
                            <Button variant="primary" className="w-full" onClick={retryOpenDeposit}>
                                {tCommon('tryAgain')}
                            </Button>
                        </PageStack.Center>
                    </PageStack>
                )
            }
            if (shouldLookupOpenDeposit && (openDepositUnsettled || openDeposit)) {
                return (
                    <PageStack>
                        <NavHeader title={t('title')} onPrev={onBack} />
                        <ProcessingScreen
                            title={t('manteca.orderCheckingTitle')}
                            description={t('manteca.orderCheckingDescription')}
                        />
                    </PageStack>
                )
            }
            return null
        }
        return (
            <MantecaDepositShareDetails
                depositDetails={depositDetails}
                arsStatus={arsDeposit ? arsDepositStatus : undefined}
                // the new order starts from the old one's amount, in its currency, so one tap makes it again
                onStartOver={() => {
                    didAutoResumeRef.current = true
                    clearCachedMantecaDeposit(userId, selectedCountry?.currency)
                    setDepositDetails(undefined)
                    void setUrlState({
                        step: 'inputAmount',
                        amount: depositDetails.stages['1'].thresholdAmount,
                        currency: depositDetails.stages['1'].asset as CurrencyDenomination,
                    })
                }}
                // Lets users return to inputAmount after an auto-resumed unpaid order without
                // cancelling the active order until they explicitly confirm a replacement.
                onChangeAmount={
                    residenceGatedCountry
                        ? () => {
                              didAutoResumeRef.current = true
                              setDepositDetails(undefined)
                              void setUrlState({
                                  step: 'inputAmount',
                                  amount: depositDetails.stages['1'].thresholdAmount,
                                  currency: depositDetails.stages['1'].asset as CurrencyDenomination,
                              })
                          }
                        : undefined
                }
                // Settled screen: the deposit is already created. Leave the flow the
                // way the input step does, not back to `inputAmount` (which would let
                // the user start a second deposit).
                onBack={onBack}
                onDone={leaveToOrigin}
                onSent={leaveToOrigin}
                // the order id lets support find a late transfer to reconcile by hand
                onContactSupport={() =>
                    openSupportWithMessage(t('manteca.supportOrderPrefill', { orderId: depositDetails.id }))
                }
            />
        )
    }

    return null
}

export default MantecaAddMoneyFlow
