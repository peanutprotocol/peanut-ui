'use client'

import { COUNTRY_SPECIFIC_METHODS, countryData, type SpecificPaymentMethod } from '@/components/AddMoney/consts'
import { getCardPosition } from '@/components/Global/Card/card.utils'
import { Section } from '@/components/0_Bruddle/Section'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import Badge from '@/components/Global/Badges/Badge'
import { type IconName } from '@/components/Global/Icons/Icon'
import NavHeader from '@/components/Global/NavHeader'
import AvatarWithBadge from '@/components/Profile/AvatarWithBadge'
import { getColorForUsername } from '@/utils/color.utils'
import { type StaticImageData } from 'next/image'
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useSendFlowOrigin } from '@/hooks/useSendFlowOrigin'
import { useReturnTo, useSafeBack } from '@/hooks/useSafeBack'
import { readReturnTo } from '@/utils/return-to.utils'
import { rewriteMethodPath } from '@/utils/native-routes'
import { isCapacitor } from '@/utils/capacitor'
import EmptyState from '../Global/EmptyStates/EmptyState'
import { useAuth } from '@/context/authContext'
import { parseAsStringEnum, useQueryState } from 'nuqs'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
    DynamicBankAccountForm,
    type BankFormSubmitResult,
    type DynamicBankAccountFormHandle,
} from './DynamicBankAccountForm'
import { addBankAccount } from '@/app/actions/users'
import { type AddBankAccountPayload } from '@/app/actions/types/users.types'
import { useOptionalWithdrawFlow } from '@/features/withdraw/WithdrawFlowContext'
import {
    bankWithdrawRouteKey,
    currentBankWithdrawRouteKey,
    useBankWithdrawKycDraft,
} from '@/features/withdraw/BankWithdrawKycDraft'
import { useWithdrawAmount, useWithdrawDestinationAmount } from '@/features/withdraw/useWithdrawAmount'
import { bankAmountCurrency, isUsdBankAccount } from '@/features/withdraw/bank-amount'
import { withdrawAmountStepUrl } from '@/features/withdraw/routes'
import { liveRailsForCountry } from '@/features/destinations/country-rails'
import { type Account } from '@/interfaces/interfaces'
import { getCountryCodeForWithdraw } from '@/utils/withdraw.utils'
import { accountOwnerNameOf } from '@/utils/guest-claim.utils'
import {
    hasBridgeBankCorridor,
    isSavedUnderName,
    SEPA_DESTINATION,
    SEPA_PATH,
} from '@/components/AddWithdraw/bank-corridors'
import { DeviceType, useDeviceType } from '@/hooks/useGetDeviceType'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { InitiateKycModal } from '@/components/Kyc/InitiateKycModal'
import { useCapabilities } from '@/hooks/useCapabilities'
import type { NextAction } from '@/types/capabilities'
import {
    capabilityStateForProfile,
    deriveGate,
    gateRemedy,
    resolveKycModalVariant,
    getGateUserMessage,
    getGateReasonCode,
    isVerifiableGate,
    type GateState,
} from '@/utils/capability-gate'
import { informationRequestHref } from '@/features/information-requests/informationRequestRoutes'
import { railJurisdictionForBank } from '@/utils/bridge.utils'
import { resolveBridgeTosActionKey } from '@/utils/bridge-tos.utils'
import { useBankRegionIntent } from '@/hooks/useBankRegionIntent'
import { useBridgeProviderId } from '@/hooks/useBridgeProviderId'
import { providerForRegionIntent } from '@/utils/regions.utils'
import { useTosGuard } from '@/hooks/useTosGuard'
import { useWaitingOnProviderModal } from '@/hooks/useWaitingOnProviderModal'
import { BridgeTosStep } from '@/components/Kyc/BridgeTosStep'
import { KycReverificationPendingModal } from '@/components/Kyc/KycReverificationPendingModal'
import Loading from '@/components/Global/Loading'
import ProvideEmailStep from '@/components/Kyc/ProvideEmailStep'
import { useGateActions } from '@/hooks/useGateActions'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import { useKillSwitches } from '@/features/kill-switches/useKillSwitches'
import { useLocale, useTranslations } from 'next-intl'
import { localizedCountryTitle } from '@/utils/country-name.utils'
import { isPixPagePath, PIX_WITHDRAW_PATH } from '@/features/pix/pix.routes'
import { keepPixWithdrawDraft, readPixWithdrawDraft } from '@/features/pix/pixWithdrawDraft'

interface AddWithdrawCountriesListProps {
    flow: 'add' | 'withdraw'
}

/** A submit that stopped because the screen it was made on is gone. Silent: the form only resets its spinner. */
const SUBMIT_CANCELLED = { error: 'cancelled', silent: true }

/** A rail whose page runs its own flow, with its own amount step: a Manteca page or a neutral Pix page. */
const opensOwnFlow = (path: string | undefined) => !!path && (path.includes('/manteca') || isPixPagePath(path))

const AddWithdrawCountriesList = ({ flow }: AddWithdrawCountriesListProps) => {
    const { pixBrazilOnrampMaintenance } = useKillSwitches()
    const router = useRouter()
    const params = useParams()
    const searchParams = useSearchParams()
    const pathname = usePathname()
    const onBack = useSafeBack(flow === 'add' ? '/add-money' : '/withdraw')
    const locale = useLocale()
    const t = useTranslations('withdraw')
    const tAddMoney = useTranslations('addMoney')
    const tDeposit = useTranslations('depositAccounts')
    const tNav = useTranslations('navigation')
    const tCommon = useTranslations('common')

    // check if coming from send flow and what type
    const methodParam = searchParams.get('method')
    // this list also serves the add-money flow, which navigates with its own
    // ?method=bank — so the marker alone doesn't mean "send". Same guard as
    // AddWithdrawRouterView.
    const isBankFromSend = useSendFlowOrigin().isBankFromSend && flow === 'withdraw'
    // Back from a country returns to the list it was picked from. Rewinding,
    // not pushing: a pushed list kept the country page under it, so browser
    // back from the list reopened the country.
    // A caller that names its page (Rates & fees) gets the user back there (TASK-23925).
    const leaveForParent = useReturnTo(
        readReturnTo(searchParams, pathname) ??
            (flow === 'add'
                ? '/add-money?method=bank'
                : isBankFromSend
                  ? `/withdraw?showAll=true&method=${methodParam}`
                  : '/withdraw?showAll=true&rail=bank')
    )

    // hooks
    const { deviceType } = useDeviceType()
    const { user, fetchUser } = useAuth()
    const userId = user?.user?.userId
    const kycDraft = useBankWithdrawKycDraft()
    const draftOrigin = flow === 'withdraw' && kycDraft ? bankWithdrawRouteKey(pathname, searchParams) : null
    const [isKycModalOpen, setIsKycModalOpen] = useState(false)
    const dismissKyc = () => {
        if (flow === 'withdraw') kycDraft?.clear()
        setIsKycModalOpen(false)
    }
    // Withdraw flow memory is scoped to /withdraw — null under /add-money.
    // Every write below is inside a `flow === 'withdraw'` branch.
    const withdrawFlow = useOptionalWithdrawFlow()
    // the one typed amount, carried in the URL across /withdraw/* routes
    const [urlAmount, setUrlAmount] = useWithdrawAmount()
    const [destinationAmount] = useWithdrawDestinationAmount()

    // inline sumsub kyc flow for bridge bank users who need verification
    // regionIntent is NOT passed here to avoid creating a backend record on mount.
    // intent is passed at call time, derived from the destination country.
    const sumsubFlow = useMultiPhaseKycFlow({
        onKycSuccess: () => {
            setIsKycModalOpen(false)
            // The `view: 'form'` branch below renders DynamicBankAccountForm —
            // the offramp/withdraw bank-account input form. That's correct for
            // `flow === 'withdraw'` (user enters THEIR bank account to receive
            // funds) but completely wrong for `flow === 'add'`, which needs
            // Bridge's deposit instructions (an account belonging to Bridge
            // that the user wires TO). Pre-fix this unconditional setView
            // surfaced the withdraw form under an "Add money" title — the
            // EEA QA Bug #5 ("Submitted, but still asking for account holder
            // details when I'm trying to add money"). Route add-money users
            // to /add-money/[country]/bank instead, which mounts
            // AddMoneyBankDetails (deposit-instructions display).
            if (flow === 'add') {
                const countrySlug = currentCountry?.path
                // rewriteMethodPath → native: /add-money?country=<slug>&view=bank
                router.push(countrySlug ? rewriteMethodPath(`/add-money/${countrySlug}/bank`) : '/add-money')
                return
            }
            void setStepParam('form')
        },
        onManualClose: dismissKyc,
    })

    // component level states. The screen is named in the URL, not inferred:
    // `?step=form` is the bank-account form, no `step` is the rail list. It used
    // to flip to the form purely because `?amount=` was present, which tied the
    // screen to a value that now arrives AFTER the destination (TASK-22589).
    // `step` is the name every flow in the app gives its cursor; `?view=` stays
    // the native route selector (`?view=bank` is a rewritten path segment, not
    // a step) and old `?view=form` links are rewritten below.
    const [stepParam, setStepParam] = useQueryState('step', parseAsStringEnum(['form']))
    const [viewParam, setViewParam] = useQueryState('view', parseAsStringEnum(['form', 'bank']))
    const formRef = useRef<DynamicBankAccountFormHandle>(null)

    // read country from path params (web: /add-money/india) or query params (native: /add-money?country=india)
    const countryFromQuery = searchParams.get('country')
    const viewFromQuery = viewParam
    const rawCountry = countryFromQuery || params.country
    const countryPathParts = Array.isArray(rawCountry) ? rawCountry : [rawCountry].filter(Boolean)
    const isBankPage = viewFromQuery === 'bank' || countryPathParts[countryPathParts.length - 1] === 'bank'
    const countrySlugFromUrl =
        isBankPage && !viewFromQuery ? countryPathParts.slice(0, -1).join('-') : countryPathParts.join('-')

    // Old links still say "form" two older ways: /withdraw/<country>?amount=50
    // was the bank form before the screen got its own name, and `?view=form`
    // was that name for one release. Name it `step`, keep the amount, and the
    // user lands where the link meant to send them.
    useEffect(() => {
        if (flow !== 'withdraw' || stepParam) return
        if (viewParam === 'form') {
            void setViewParam(null)
            void setStepParam('form')
            return
        }
        if (urlAmount) void setStepParam('form')
    }, [flow, stepParam, viewParam, urlAmount, setStepParam, setViewParam])

    // The euro area is a destination, not a country: SEPA routes by IBAN, so the
    // form is reached with no country picked and reads it off the IBAN instead
    // (QA round 2, Q2). It is deliberately absent from `countryData` so no
    // country list can ever offer it as a country.
    const isSepaDestination = countrySlugFromUrl === SEPA_PATH
    const currentCountry = isSepaDestination
        ? SEPA_DESTINATION
        : countryData.find((country) => country.type === 'country' && country.path === countrySlugFromUrl)

    // The country's live withdraw rails answer two questions on this screen:
    // which rail the bank form is collecting details for, and whether the rail
    // list was skipped on the way in. One live rail means it was — the country
    // pick goes straight to the form (see WithdrawMethodView).
    const liveRails = useMemo(
        () => (flow === 'withdraw' && currentCountry ? liveRailsForCountry(currentCountry.id, 'withdraw') : []),
        [flow, currentCountry]
    )
    const bankRail = liveRails.find((rail) => rail.id.endsWith('-default-bank-withdraw'))
    const railListSkipped = liveRails.length === 1
    // The euro area has no rail list of its own — it IS the euro bank form, so a
    // link straight to it never lands on an empty list screen.
    const view =
        isSepaDestination || stepParam === 'form' || (railListSkipped && bankRail && !opensOwnFlow(bankRail.path))
            ? 'form'
            : 'list'

    // A URL is not a permission. The form rendered for `?step=form` on ANY
    // country, so a hand-edited URL reached a form whose submit can only fail
    // with "unsupported country". The review page one step later already
    // refuses the same URL — this is that guard, one screen earlier
    // (useBridgeOfframpFlow: validate country is supported for bank
    // withdrawals). The euro area passes it: SEPA is a corridor of its own.
    useEffect(() => {
        if (flow !== 'withdraw' || view !== 'form') return
        if (!currentCountry || hasBridgeBankCorridor(currentCountry.id)) return
        router.replace(`/withdraw${isBankFromSend ? `?method=${methodParam}` : ''}`)
    }, [flow, view, currentCountry, router, isBankFromSend, methodParam])

    // A country whose one live rail is Manteca has no screen here: it forwards to
    // that flow. Known from the URL on the first render, so the rail list never
    // shows on the way (TASK-23054).
    const mantecaForwardPath = liveRails.length === 1 && opensOwnFlow(liveRails[0].path) ? liveRails[0].path : undefined
    useEffect(() => {
        if (!mantecaForwardPath) return
        const extra = new URLSearchParams()
        if (isBankFromSend && methodParam) extra.set('sendMethod', methodParam)
        // the Pix withdraw form never rides in the URL: the amount goes in the account's draft
        if (urlAmount && mantecaForwardPath.startsWith(PIX_WITHDRAW_PATH)) {
            const pixFlow = isBankFromSend ? 'send' : 'withdraw'
            keepPixWithdrawDraft(userId, pixFlow, {
                ...readPixWithdrawDraft(userId, pixFlow),
                amountUsd: urlAmount,
                amountBrl: '',
                spendUsd: '',
            })
        } else if (urlAmount) extra.set('amount', urlAmount)
        router.replace(rewriteMethodPath(mantecaForwardPath, extra.toString()))
    }, [mantecaForwardPath, router, isBankFromSend, methodParam, urlAmount, userId])

    // Provider-blind bank-channel deposit gate, country-scoped to the rail
    // jurisdiction of the country the user is on. Reads through
    // useCapabilities's role-aware primitives — see utils/capability-gate.ts.
    //
    // SCOPE rationale: without the country narrowing, a stuck/rejected rail in
    // an unrelated jurisdiction (e.g. a Bridge BANK_TRANSFER_MX row from the
    // 2026-06-01 sync) trips `blocked-rejection` here and the user sees
    // "We couldn't unlock this" on a country whose own rail is fine.
    //
    // The gate's `kind` is the SOLE go/no-go signal here — same as the sibling
    // /add-money/[country]/bank/page.tsx. Do NOT layer a separate "is any bank
    // rail pending?" check on top: a `ready` gate already means the user has a
    // working in-scope rail, and `deriveGate` deliberately ranks `ready` above
    // `pending`/`waiting-on-provider` so a pending sibling rail (a legit
    // second-country enrollment, a still-provisioning rail) can't re-block
    // them. The prior unscoped `isBankRailUnderReview` check did exactly that
    // and dead-ended ready users behind a "You're all set / Go back" modal.
    const { capabilities, gateFor, nextActions } = useCapabilities()
    const bankRegionIntent = useBankRegionIntent()
    const bridgeProviderId = useBridgeProviderId()
    const bankCountry = useMemo(() => railJurisdictionForBank(currentCountry?.id), [currentCountry?.id])
    // This screen serves both the add-money (deposit) and withdraw flows. Gate on
    // the operation that matches the flow — a withdraw-enabled but deposit-blocked
    // user must not be blocked here, and the reverse.
    const gateOp = flow === 'withdraw' ? 'withdraw' : 'deposit'
    const gateScope = useMemo(() => ({ channel: 'bank' as const, country: bankCountry }), [bankCountry])
    const renderGate = useMemo(() => gateFor(gateOp, gateScope), [gateFor, gateOp, gateScope])
    // A submit resolves its gate from the profile it fetched. When that verdict
    // blocks, it is presented from here until the context has rendered a newer
    // user than the one the submit saw — the render gate can still say `ready`.
    const [fetchedBlock, setFetchedBlock] = useState<{
        gate: GateState
        nextActions: readonly NextAction[]
        seenUser: typeof user
    } | null>(null)
    const userRef = useRef(user)
    userRef.current = user
    useEffect(() => {
        if (fetchedBlock && user !== fetchedBlock.seenUser) setFetchedBlock(null)
    }, [user, fetchedBlock])
    const gate = fetchedBlock?.gate ?? renderGate
    const modalNextActions = fetchedBlock?.nextActions ?? nextActions
    // `openTos`, not `guardWithTos`: the verdict is resolved here, for this
    // country and operation (or the fetched profile); the guard's own unscoped
    // deposit read can still say ready
    const { openTos, showBridgeTos, hideTos } = useTosGuard()
    const [showProvideEmail, setShowProvideEmail] = useState(false)
    const gateActions = useGateActions(sumsubFlow)
    // wait-only gates (provider review, provisioning) get the amount steps' "please wait"
    const pendingModal = useWaitingOnProviderModal(gate)
    const openPendingModal = pendingModal.open

    // stores the callback to replay after tos acceptance in the list view
    const pendingAfterTosRef = useRef<(() => void) | null>(null)

    // A rail tapped on a `loading` gate is held on its row and replayed once,
    // when the gate answers, for the country it was made on.
    const [heldMethod, setHeldMethod] = useState<{ method: SpecificPaymentMethod; countryPath: string } | null>(null)
    const replayHeldRef = useRef<(method: SpecificPaymentMethod) => void>(() => {})
    useEffect(() => {
        if (!heldMethod || gate.kind === 'loading') return
        setHeldMethod(null)
        if (heldMethod.countryPath !== currentCountry?.path) return
        replayHeldRef.current(heldMethod.method)
    }, [heldMethod, gate.kind, currentCountry?.path])

    // A submit belongs to the screen it started on (country, view, mount): it
    // re-checks this generation after every await and stops, settled, when it moved.
    const submitGenerationRef = useRef(0)
    const cancelHeldSubmit = useCallback(() => {
        submitGenerationRef.current += 1
        setFetchedBlock(null)
    }, [])
    useEffect(() => cancelHeldSubmit, [cancelHeldSubmit, view, currentCountry?.path])

    // close kyc modal when sumsub sdk opens
    useEffect(() => {
        if (sumsubFlow.showWrapper) setIsKycModalOpen(false)
    }, [sumsubFlow.showWrapper])

    /** returns true if the user is gated (caller should return early) */
    const checkBridgeGate = useCallback(
        (method: SpecificPaymentMethod, replay: () => void): boolean => {
            if (gate.kind === 'ready') return false
            if (gate.kind === 'loading') {
                // capabilities have not answered yet: hold the tap on its row and
                // run it once they have (the effect above), instead of dropping it
                setHeldMethod({ method, countryPath: currentCountry?.path ?? '' })
                return true
            }
            if (
                gateRemedy(gate) === 'information-request' &&
                gate.kind === 'fixable-rejection' &&
                gate.informationRequestId
            ) {
                router.push(informationRequestHref(gate.informationRequestId))
                return true
            }
            if (!isVerifiableGate(gate.kind) && gate.kind !== 'accept-tos') {
                // provider doing internal review (Bridge KYC review, post_processing)
                // or a rail still provisioning: no user action to take. Say so —
                // the KYC modal would imply there is one.
                openPendingModal()
                return true
            }
            if (gate.kind === 'accept-tos') {
                pendingAfterTosRef.current = replay
                openTos()
            } else if (gate.kind === 'provide-email') {
                setShowProvideEmail(true)
            } else {
                setIsKycModalOpen(true)
            }
            return true
        },
        [gate, openTos, currentCountry?.path, openPendingModal]
    )

    /**
     * The amount step for the account just picked or added. When it replaces a
     * refused one paid in the same bank currency, the amount stays as typed. In
     * another currency the number means something else, so it is dropped: a UK
     * IBAN is paid in EUR, a UK sort code in GBP.
     */
    const amountStepUrl = (account: Account) => {
        const currency = bankAmountCurrency(account)
        const isSameCurrency = !!currency && currency === bankAmountCurrency(withdrawFlow?.refusedBankAccount)
        return withdrawAmountStepUrl({
            method: isBankFromSend ? methodParam : null,
            // the amount step of a dollar account reads `amount`
            amount:
                urlAmount ||
                (isUsdBankAccount(account) && isUsdBankAccount(withdrawFlow?.refusedBankAccount)
                    ? destinationAmount
                    : ''),
            destinationAmount: isSameCurrency ? destinationAmount : null,
            amountCurrency: isSameCurrency && urlAmount && !destinationAmount ? 'usd' : null,
            // the review that refused the last account read `amount` as the total
            isTotal:
                !!withdrawFlow?.refusedBankAccount && isUsdBankAccount(account) && !!urlAmount && !destinationAmount,
        })
    }

    const handleFormSubmit = async (payload: AddBankAccountPayload): Promise<BankFormSubmitResult> => {
        const generation = submitGenerationRef.current
        const cancelled = () =>
            submitGenerationRef.current !== generation ||
            userRef.current?.user?.userId !== userId ||
            (draftOrigin !== null && currentBankWithdrawRouteKey() !== draftOrigin)

        if (cancelled()) return SUBMIT_CANCELLED
        // re-fetch user to ensure we have the latest KYC status
        // (the multi-phase flow may have completed but websocket/state not yet propagated)
        // strict: a failed refresh rejects instead of handing back the cached
        // profile — nothing is gated on a profile the refresh could not confirm
        let profile: Awaited<ReturnType<typeof fetchUser>>
        try {
            profile = await fetchUser({ throwOnError: true })
        } catch {
            return cancelled() ? SUBMIT_CANCELLED : { error: tCommon('genericError') }
        }
        if (cancelled()) return SUBMIT_CANCELLED
        // no profile (expired session): nothing to gate on, so nothing is sent
        if (!profile) return { error: tCommon('genericError') }
        if (userId && profile.user?.userId !== userId) return SUBMIT_CANCELLED
        // the fetched profile's verdict, not a render's: a render can lag the fetch
        const fetchedCapabilities = capabilityStateForProfile(profile, false)
        const settled = deriveGate(fetchedCapabilities, gateOp, gateScope)

        // unified bridge gate: tos → fixable rejection → blocked → enrollment
        // return a non-visible error to prevent the form from treating this as success
        if (settled.kind !== 'ready') {
            if (profile !== userRef.current)
                setFetchedBlock({
                    gate: settled,
                    nextActions: fetchedCapabilities.nextActions,
                    seenUser: userRef.current,
                })
            if (
                gateRemedy(settled) === 'information-request' &&
                settled.kind === 'fixable-rejection' &&
                settled.informationRequestId
            ) {
                if (draftOrigin) {
                    const draft = formRef.current?.getOwnIbanDraft?.()
                    if (draft) kycDraft?.remember(draftOrigin, draft)
                    else kycDraft?.clear()
                }
                router.push(informationRequestHref(settled.informationRequestId))
                return { error: 'gate_blocked', silent: true }
            }
            if (!isVerifiableGate(settled.kind) && settled.kind !== 'accept-tos') {
                // provider doing internal review or a rail still provisioning:
                // no user action available — show the wait, not a KYC modal
                openPendingModal()
            } else if (settled.kind === 'accept-tos') {
                openTos()
            } else if (settled.kind === 'provide-email') {
                // A rail that flipped to email-blocked between form-open and submit
                // is self-serve — open the email sheet, NOT the contact-support KYC
                // modal (mirrors checkBridgeGate; the whole point of provide-email).
                setShowProvideEmail(true)
            } else {
                if (draftOrigin) {
                    // The modal can route directly to /verify, unmounting /withdraw.
                    // Capture the displayed form before opening it.
                    const draft = formRef.current?.getOwnIbanDraft?.()
                    if (draft) kycDraft?.remember(draftOrigin, draft)
                    else kycDraft?.clear()
                }
                setIsKycModalOpen(true)
            }
            return { error: 'gate_blocked', silent: true }
        }

        // ready: an in-scope bank rail is enabled, so the account can be added
        // directly. Email and name are collected by sumsub — not checked here.
        const result = await addBankAccount(payload)
        if (cancelled()) return SUBMIT_CANCELLED
        if (result.error) {
            return { error: result.error }
        }
        if (!result.data) {
            return { error: tAddMoney('errors.bankAccountFailed') }
        }
        const { businessName } = payload.accountOwnerName
        if (businessName && !isSavedUnderName(result.data, businessName)) {
            const savedName = result.data.details?.accountOwnerName?.trim()
            return savedName
                ? { error: t('bankForm.companySavedOtherName', { name: savedName }), field: 'accountOwnerName' }
                : { error: tAddMoney('errors.bankAccountFailed') }
        }
        if (flow === 'withdraw') kycDraft?.clear()

        // after successfully adding, we refetch user data to get the new account.
        const updatedUser = await fetchUser() // refetch user to get the new bank account
        if (cancelled()) return SUBMIT_CANCELLED

        // Found by the id the API answered, not by being new: a corrected
        // routing number or sort code updates the saved account in place. It
        // counts only if it names the Bridge account the API answered with. A
        // failed or lagging refetch can still show the old one, which pays
        // the old bank.
        const addedAccount = updatedUser?.accounts.find(
            (acc) => acc.id === result.data?.id && acc.bridgeAccountId === result.data?.bridgeAccountId
        )

        let destinationAccount = addedAccount
        if (!destinationAccount) {
            // fallback to the previous method if we can't find the new account
            // this can happen if the user object is not updated immediately
            const newAccountFromResponse = result.data as Account
            // The freshly-added account hasn't surfaced in the user refetch yet.
            // The add-bank-account response is the projected wire shape, so it
            // already carries bridgeAccountId + the legacy `type`. Guard: without
            // a bridgeAccountId the confirm step dead-ends on "Bank account is
            // missing", so surface a retryable error rather than navigating.
            if (!newAccountFromResponse?.bridgeAccountId) {
                return { error: tAddMoney('errors.bankAccountSettingUp') }
            }
            // ensure details has accountOwnerName for confirmation page display
            newAccountFromResponse.details = {
                ...(newAccountFromResponse.details || {}),
                countryCode: payload.countryCode,
                countryName: payload.countryName,
                bankName: newAccountFromResponse.details?.bankName || null,
                // the name the account is saved under can differ in case from the typed one
                accountOwnerName:
                    newAccountFromResponse.details?.accountOwnerName?.trim() ||
                    accountOwnerNameOf(payload.accountOwnerName),
            }
            destinationAccount = newAccountFromResponse
        }
        withdrawFlow?.setSelectedBankAccount(destinationAccount)

        // The destination is settled — the amount step is next, and it is
        // the last thing the user fills in before the review.
        selectBankMethod()
        router.push(amountStepUrl(destinationAccount))
        return {}
    }

    /**
     * Name the bank rail in flow memory. The form can also be entered cold — a
     * refresh, or a link straight to `?view=form` — and memory does not survive
     * that, so both handoffs out of the form call this rather than assume the
     * rail list set it. Without it the amount step's guard sees no method and
     * bounces the user back, losing the account they just added.
     */
    const selectBankMethod = useCallback(
        (title?: string) => {
            withdrawFlow?.setSelectedMethod({
                type: 'bridge',
                countryPath: currentCountry?.path,
                currency: currentCountry?.currency,
                title: title ?? bankRail?.title,
            })
        },
        [withdrawFlow, currentCountry, bankRail]
    )

    const handleWithdrawMethodClick = (method: SpecificPaymentMethod) => {
        // a new tap is the new intent: a rail still held for the gate is let go
        setHeldMethod(null)
        if (method.path && opensOwnFlow(method.path)) {
            // Manteca methods route directly (has own amount input). The path
            // already carries its own `method=<rail>` (bank-transfer/pix), so the
            // send origin travels in the dedicated `sendMethod` param — appending a
            // second `method=` would lose to the first and drop the send origin,
            // sending Back to Withdraw instead of Send. Mirror the single-rail
            // redirect above, which already writes sendMethod.
            const extraParams = isBankFromSend ? `sendMethod=${methodParam}` : undefined
            router.push(rewriteMethodPath(method.path, extraParams))
        } else if (method.id.includes('default-bank-withdraw')) {
            if (checkBridgeGate(method, () => handleWithdrawMethodClick(method))) return

            // Bridge methods: set in context and open the bank-account form.
            // The amount comes after the destination now (TASK-22589).
            selectBankMethod(method.title)
            void setViewParam('form')
            return
        } else if (method.path) {
            // other methods with paths — rewrite dynamic routes for native. Forward
            // the send origin in the dedicated `sendMethod` param, same as the
            // manteca branch, so a path that carries its own `method=` never masks it.
            const extraParams = isBankFromSend ? `sendMethod=${methodParam}` : undefined
            router.push(rewriteMethodPath(method.path, extraParams))
        }
    }

    const handleAddMethodClick = (method: SpecificPaymentMethod) => {
        setHeldMethod(null)
        if (method.path) {
            if (checkBridgeGate(method, () => handleAddMethodClick(method))) return

            const target = rewriteMethodPath(method.path)
            // force full navigation in capacitor — router.push to same page with
            // different query params doesn't trigger useSearchParams re-render in static export
            if (isCapacitor() && target.startsWith(window.location.pathname)) {
                window.location.href = target
            } else {
                router.push(target)
            }
        }
    }
    // the handlers are fresh each render; the held-tap effect runs the current one
    replayHeldRef.current = flow === 'withdraw' ? handleWithdrawMethodClick : handleAddMethodClick

    const methods = useMemo(() => {
        if (!currentCountry) return undefined

        const countryMethods = COUNTRY_SPECIFIC_METHODS[currentCountry.id]
        if (!countryMethods) return undefined

        if (flow !== 'add') {
            return countryMethods
        }

        // filter apple pay and google pay for add flow based on device type
        const filteredAddMethods = (countryMethods.add || []).filter((method) => {
            // Crypto belongs to the flow, not to a country: the Add drawer
            // offers it before the country is picked, and it does the same
            // thing in every country. Listing it again here made the second
            // row of every country list a repeat of a choice already made.
            if (method.id === 'crypto-add') {
                return false
            }
            if (method.id === 'apple-pay-add') {
                return deviceType === DeviceType.IOS || deviceType === DeviceType.WEB
            }
            if (method.id === 'google-pay-add') {
                return deviceType === DeviceType.ANDROID || deviceType === DeviceType.WEB
            }

            return true
        })

        return {
            ...countryMethods,
            add: filteredAddMethods,
        }
    }, [currentCountry, flow, deviceType])

    if (!currentCountry) {
        return (
            <div className="space-y-8 self-start">
                <NavHeader title={tCommon('notFound')} onPrev={onBack} />
                <EmptyState
                    title={tCommon('countryNotFound')}
                    description={tCommon('tryDifferentCountry')}
                    icon="search"
                />
            </div>
        )
    }

    // The redirect above is in flight. Rendering the form meanwhile would flash
    // a screen the user cannot complete, which is the thing being prevented.
    if (view === 'form' && flow === 'withdraw' && !hasBridgeBankCorridor(currentCountry.id)) return null
    if (mantecaForwardPath) return null

    const verifyEntry = { intent: bankRegionIntent(currentCountry), targetCountry: currentCountry?.id }
    // shared modals — rendered once regardless of view (form vs list)
    const sharedModals = (
        <>
            <InitiateKycModal
                cooldownActive={!!sumsubFlow.errorCooldown}
                visible={isKycModalOpen}
                source={flow === 'withdraw' ? 'withdraw_bank' : 'unlock_payments'}
                onClose={dismissKyc}
                onVerify={() => gateActions.verify(gate, { provider: 'BRIDGE', ...verifyEntry })}
                verifyEntry={verifyEntry}
                onContactSupport={() => {
                    dismissKyc()
                    gateActions.contactSupport(gate)
                }}
                isLoading={sumsubFlow.isLoading}
                error={sumsubFlow.error}
                variant={resolveKycModalVariant(gate)}
                providerMessage={getGateUserMessage(gate)}
                reasonCode={getGateReasonCode(gate)}
                nextAction={gate.kind === 'fixable-rejection' ? gate.nextAction : undefined}
                nextActions={modalNextActions}
                pendingSince={gate.kind === 'waiting-on-provider' ? gate.pendingSince : undefined}
                providerId={
                    providerForRegionIntent(bankRegionIntent(currentCountry)) === 'bridge'
                        ? bridgeProviderId
                        : undefined
                }
            />
            <BridgeTosStep
                visible={showBridgeTos}
                country={currentCountry?.id}
                actionKey={resolveBridgeTosActionKey({
                    capabilities,
                    nextActions: modalNextActions,
                    currency: currentCountry?.currency,
                    country: bankCountry ?? currentCountry?.id,
                })}
                onComplete={() => {
                    hideTos()
                    const replay = pendingAfterTosRef.current
                    pendingAfterTosRef.current = null
                    if (replay) replay()
                    else formRef.current?.handleSubmit()
                }}
                onSkip={hideTos}
            />
            <ProvideEmailStep
                visible={showProvideEmail}
                onComplete={() => setShowProvideEmail(false)}
                onSkip={() => setShowProvideEmail(false)}
            />
            <KycReverificationPendingModal
                isOpen={pendingModal.isOpen}
                onClose={pendingModal.close}
                message={pendingModal.message}
                onContactSupport={pendingModal.onContactSupport}
            />
            <SumsubKycModals flow={sumsubFlow} onCooldownClose={dismissKyc} />
        </>
    )

    if (view === 'form') {
        return (
            <div className="flex min-h-inherit flex-col justify-normal gap-8">
                <NavHeader
                    title={
                        flow === 'withdraw' ? (isBankFromSend ? tNav('send') : tNav('withdraw')) : tAddMoney('title')
                    }
                    onPrev={() => {
                        // ensure kyc modal isn't open so late success events don't flip view
                        dismissKyc()
                        // a submit still in flight is not to run on a screen
                        // the user has left
                        cancelHeldSubmit()
                        withdrawFlow?.setSelectedMethod(null)

                        // The rail list was skipped on the way in, so going back
                        // to it would land the user on a screen they never chose.
                        // Return them to the country pick instead. The euro area
                        // has no rail list at all — clearing `step` would leave
                        // the user on the same form with a dead back button.
                        if (railListSkipped || isSepaDestination) {
                            withdrawFlow?.setSelectedBankAccount(null)
                            leaveForParent()
                            return
                        }
                        // Only update query state when staying on this route. A queued
                        // nuqs update can otherwise overwrite the country-list navigation.
                        void setUrlAmount(null)
                        void setStepParam(null)
                        void setViewParam(null)
                    }}
                />
                <DynamicBankAccountForm
                    key={`${currentCountry.path}:${userId ?? ''}`}
                    ref={formRef}
                    country={getCountryCodeForWithdraw(currentCountry.id)}
                    onSuccess={handleFormSubmit}
                    restoredOwnIbanDraft={draftOrigin ? kycDraft?.read(draftOrigin) : undefined}
                    error={null}
                    amountDisplay={urlAmount}
                    refusedAccountId={withdrawFlow?.refusedBankAccount?.id}
                    onExistingAccount={(account) => {
                        // the typed account already exists — select it and carry
                        // on to the amount step, keeping the send marker
                        if (flow === 'withdraw') kycDraft?.clear()
                        selectBankMethod()
                        withdrawFlow?.setSelectedBankAccount(account)
                        router.push(amountStepUrl(account))
                    }}
                />
                {sharedModals}
            </div>
        )
    }

    const renderPaymentMethods = (title: string, paymentMethods: SpecificPaymentMethod[]) => {
        if (!paymentMethods || paymentMethods.length === 0) {
            return null
        }

        return (
            <Section title={title}>
                <div className="flex flex-col">
                    {paymentMethods.map((method, index) => {
                        // BRL-via-PIX onramp is warn-only under maintenance: tag the Pix option but
                        // keep it clickable (do not set isDisabled).
                        const isPixOnrampUnderMaintenance =
                            flow === 'add' && method.id === 'pix-add' && pixBrazilOnrampMaintenance
                        // the row a tap is held on carries the wait, and takes
                        // no second tap while it does
                        const isHeld = heldMethod?.method.id === method.id
                        // Argentina's one bank row opens the screen that takes a transfer
                        // from Mercado Pago or a bank, so it names both, Mercado Pago first
                        // (TASK-21375). Its own key: the shared rail name also sits inside
                        // sentences on the request and account screens.
                        const isArgentinaBank =
                            flow === 'add' && currentCountry.id === 'AR' && method.id === 'bank-transfer-add'
                        return (
                            <ListItem
                                key={method.id}
                                disabled={method.isSoon || isHeld}
                                title={isArgentinaBank ? tAddMoney('methods.mercadoPagoOrBank') : method.title}
                                body={
                                    <div className="text-body-xs">
                                        {isArgentinaBank
                                            ? tDeposit('corridors.BANK_TRANSFER_AR.arrivalShort')
                                            : method.description}
                                    </div>
                                }
                                leading={
                                    method.icon === ('bank' as IconName) ? (
                                        <IconBubble {...CONCEPT_ICONS.bank} size="s" />
                                    ) : method.id === 'crypto-add' || method.id === 'crypto-withdraw' ? (
                                        <IconBubble {...CONCEPT_ICONS.crypto} size="s" />
                                    ) : typeof method.icon === 'string' || method.icon === undefined ? (
                                        <AvatarWithBadge
                                            icon={method.icon as IconName}
                                            name={method.title ?? method.id}
                                            size="s"
                                            inlineStyle={{
                                                backgroundColor: getColorForUsername(method.title).lightShade,
                                                color: 'black',
                                            }}
                                        />
                                    ) : (
                                        // the Pix or Mercado Pago mark (AddMoney/consts), drawn the way
                                        // CONCEPT_ICONS draws it; the row title names the method
                                        <IconBubble logo={method.icon as StaticImageData} size="s" />
                                    )
                                }
                                trailing={
                                    isHeld ? (
                                        <Loading />
                                    ) : method.isSoon ? (
                                        <Badge status="soon" size="small" />
                                    ) : isPixOnrampUnderMaintenance ? (
                                        // the kill switch stops the method for now: the status word Paused
                                        <StatusPill word="paused" />
                                    ) : null
                                }
                                chevron={!method.isSoon && !isPixOnrampUnderMaintenance && !isHeld}
                                onClick={() => {
                                    if (flow === 'withdraw') {
                                        handleWithdrawMethodClick(method)
                                    } else if (method.path) {
                                        handleAddMethodClick(method)
                                    }
                                }}
                                position={getCardPosition(index, paymentMethods.length)}
                            />
                        )
                    })}
                </div>
            </Section>
        )
    }

    return (
        <div className="space-y-8 w-full self-start">
            <NavHeader
                title={localizedCountryTitle(locale, currentCountry)}
                onPrev={() => {
                    // a tap still held for the gate must not run into the
                    // navigation that is leaving this screen
                    setHeldMethod(null)
                    if (flow === 'withdraw') {
                        withdrawFlow?.setSelectedMethod(null)
                        withdrawFlow?.setSelectedBankAccount(null)
                        void setUrlAmount(null)
                    }
                    // the withdraw country list is only ever reached on the bank
                    // rail — without history, the fallback names it so the chooser
                    // does not re-offer crypto
                    leaveForParent()
                }}
            />
            <div className="flex-1 overflow-y-auto">
                {flow === 'add' && methods?.add && renderPaymentMethods(tAddMoney('addMoneyVia'), methods.add)}
                {flow === 'withdraw' &&
                    methods?.withdraw &&
                    renderPaymentMethods(t('chooseWithdrawingMethod'), methods.withdraw)}
            </div>
            {sharedModals}
        </div>
    )
}

export default AddWithdrawCountriesList
