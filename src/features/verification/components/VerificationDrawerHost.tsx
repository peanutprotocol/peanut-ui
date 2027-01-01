'use client'

import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { useModalsContext } from '@/context/ModalsContext'
import { BANK_HUB_PATH } from '@/features/add-money/addMoneyMethods'
import { workingAddMoneyRoute } from '@/features/add-money/workingRoute'
import { useKillSwitches } from '@/features/kill-switches/useKillSwitches'
import { ClosedRowDrawer } from '@/features/deposit-accounts/components/ClosedRowDrawer'
import { closedRowCurrency, type ClosedRow } from '@/features/deposit-accounts/hubRows'
import { isPausedCorridor, pauseReasonOf } from '@/features/deposit-accounts/pausedCorridor'
import { railIdFor } from '@/features/deposit-accounts/rails'
import { findPixRoute, pixDepositProviderRefused } from '@/features/pix/pixRoute.utils'
import { useAccountStep } from '@/features/home/useAccountStep'
import CapNudgeNotice from '@/features/limits/components/CapNudgeNotice'
import { MantecaLimitIncreaseDrawer } from '@/features/limits/components/MantecaLimitIncreaseDrawer'
import { useCapNudge } from '@/features/limits/useCapNudge'
import { useMantecaLimitIncrease } from '@/hooks/useMantecaLimitIncrease'
import { useIdentityRefusal } from '@/features/home/useIdentityRefusal'
import { useResidenceIso2s } from '@/features/deposit-accounts/useResidenceIso2s'
import { TRANSFER_CURRENCIES } from '@/features/kyc-features/accountsGroup'
import { actionSummaryKey } from '@/features/kyc-features/actionSummary'
import {
    accountEntry,
    accountWord,
    cardStatusWord,
    entryAction,
    isBankPostalCodeStep,
    offeredStatusWord,
    UNKNOWN_REPORT,
    type StatusWord,
} from '@/features/kyc-features/report'
import { isNonUnifiedBridgeAction } from '@/utils/capability-gate'
import { entryProviderId } from '@/features/kyc-features/reportFields'
import { RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useVerification } from '@/hooks/useVerification'
import { useKycDegraded } from '@/hooks/useKycDegraded'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import type { ProviderId } from '@/types/provider.types'
import { refusalLineKey } from '@/utils/identity-rejection.utils'
import { providerIdFor } from '@/utils/provider.utils'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { cloneElement, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { corridorOf, refusalReasonKey } from '../accountsDrawerModel'
import { useAccountsDrawerModel } from '../useAccountsDrawerModel'
import { useIdCheckGate } from '../useIdCheckGate'
import {
    ACCOUNT_CURRENCIES,
    useVerificationDrawer,
    type AccountCurrency,
    type DrawerSubject,
} from '../verificationDrawerParams'
import { CARD_HREF } from '../verificationRoutes'
import { informationRequestHref } from '@/features/information-requests/informationRequestRoutes'
import { InformationRequestDrawer } from '@/features/information-requests/components/InformationRequestDrawer'
import { AccountDrawer, isAccountDrawerWord } from './AccountDrawer'
import { AccountsDrawer } from './AccountsDrawer'
import { BankSetupLauncher } from '@/features/paperwork-verification/components/BankSetupLauncher'
import { AfterIdCheckDrawer } from './AfterIdCheckDrawer'
import { CardDrawer } from './CardDrawer'
import { CryptoDrawer } from './CryptoDrawer'
import { QrPaymentsDrawer } from './QrPaymentsDrawer'

const CLAIM_HREF = (corridor: string) => `/add-money?method=bank&step=claim&corridor=${corridor}`
const DETAILS_HREF = (corridor: string) => `/add-money?method=bank&step=details&corridor=${corridor}`
const ADD_MONEY_HREF = '/add-money'
const CRYPTO_DEPOSIT_HREF = '/add-money/crypto'

const isAccountCurrency = (subject: DrawerSubject | null): subject is AccountCurrency =>
    !!subject && (ACCOUNT_CURRENCIES as readonly string[]).includes(subject)
const isTransfer = (currency: string) => (TRANSFER_CURRENCIES as readonly string[]).includes(currency)

/**
 * The verification drawers, mounted once for the whole app (TASK-25133, spec 5). Any page opens one
 * by its URL parameters (`useVerificationDrawer`), so Home, Add money and the Verification screen
 * open the same drawers. The host also mounts the account steps (`useAccountStep`), so the
 * proof-of-address step starts from any page.
 *
 * Nothing mounts before the first drawer opens, and it stays mounted afterwards: a step started from
 * a drawer runs on after the drawer closes.
 */
export function VerificationDrawerHost() {
    const { drawer, limitIncreaseOpen } = useVerificationDrawer()
    const [mounted, setMounted] = useState(false)
    const anyOpen = !!drawer || !!limitIncreaseOpen
    useEffect(() => {
        if (anyOpen) setMounted(true)
    }, [anyOpen])
    return mounted || anyOpen ? <VerificationDrawers /> : null
}

function VerificationDrawers() {
    const {
        drawer,
        subject,
        limitIncreaseOpen,
        limitIncreaseGeo,
        limitIncreaseTrigger,
        open,
        openLimitIncrease,
        close,
    } = useVerificationDrawer()
    const t = useTranslations('verification.drawers')
    const tRoot = useTranslations()
    const router = useRouter()
    const { openSupportWithMessage } = useModalsContext()
    const { capabilities, nextActions, isLoading: capabilitiesLoading } = useCapabilities()
    const { disabledMantecaCurrencies } = useKillSwitches()
    const { identity, isTerminalFailure } = useIdentityVerification()
    const refusal = useIdentityRefusal()
    const { identityVerified: isVerified } = useVerification()
    const residenceIso2s = useResidenceIso2s()
    const { model: accountsModel, deposit } = useAccountsDrawerModel(drawer === 'accounts' || drawer === 'account')
    const accountStep = useAccountStep(drawer === 'accounts' || drawer === 'account')
    const isKycDegraded = useKycDegraded()
    // why a row cannot be used, once its drawer closed: verification is down, or the rail is paused
    const [closedRow, setClosedRow] = useState<ClosedRow | null>(null)
    const kycFlow = useMultiPhaseKycFlow({})
    const idCheck = useIdCheckGate(kycFlow, 'unlock_payments')
    // At Manteca's monthly limit, Manteca's info drawer offers "Increase limits" (it was on the old limits page).
    // The SDK opens here, after the drawers close: a modal under an open drawer can be neither seen nor tapped.
    const capNudge = useCapNudge()
    const capNudgeGeo = capNudge.nudge?.currency === 'BRL' ? 'BR' : capNudge.nudge ? 'AR' : undefined
    const inAppLimitIncrease = useMantecaLimitIncrease({
        geo: capNudgeGeo,
        enabled: drawer === 'accounts',
    })
    const openLimitIncreaseFor = (
        geo: 'AR' | 'BR',
        trigger: 'user_initiated' | 'cap_block' | 'close_to_limit' | 'uif_block' = 'user_initiated'
    ) => {
        if (openLimitIncrease) void openLimitIncrease(geo, trigger)
    }
    // "Set up" on a bank account before bank is set up: here, or Bridge's terms first (Aleks, 2026-12-04)
    const [bankSetup, setBankSetup] = useState<{ tap: number; corridor: string } | null>(null)
    // Clear the tap whenever the Accounts drawer leaves so reopening it never remounts
    // BankSetupLauncher and auto-fires bank activation unprompted.
    useEffect(() => {
        if (drawer !== 'accounts') setBankSetup(null)
    }, [drawer])

    const report = capabilities.features ?? UNKNOWN_REPORT
    const resolvedNextActions = capabilities.nextActions ?? nextActions ?? []
    const residenceIso2 = residenceIso2s[0]
    const locked = !isVerified
    // the push waits for the drawer's own URL write: a nuqs write that lands after router.push starts makes
    // Next drop the navigation, and "Set up" then went nowhere (the trap of TASK-24960)
    const go = (href: string) => void close().then(() => router.push(href))
    // English on purpose: the line is for the support agent
    const support = (what: string) => {
        close()
        openSupportWithMessage(`Verification: ${what}`)
    }
    const step = (currency: string) => {
        // a request for more information opens on the account's drawer, which holds its deadline
        const feature = isTransfer(currency) ? 'local' : 'bank'
        const entry = accountEntry(report, feature, currency)
        const explicitNonUnified =
            entry.state === 'action_required' &&
            isNonUnifiedBridgeAction(entryAction(entry, resolvedNextActions) ?? entry.action)
        if (!explicitNonUnified && entry.informationRequest?.state === 'open')
            return void open('account', currency as AccountCurrency)
        close()
        // During a verification outage the proof-of-address step would open the provider's broken flow,
        // and no start modal stands in front of it to show the outage: say it here, as Money settings did.
        if (isKycDegraded) return setClosedRow({ kind: 'verification-down' })
        accountStep.start(currency)
    }

    const lockedTitle = (what: DrawerSubject | null) => {
        if (isAccountCurrency(what)) return isTransfer(what) ? what : t('accountName', { currency: what })
        switch (what) {
            case 'qr':
                return tRoot('kyc.documents.qr')
            case 'card':
                return tRoot('card.entry.navTitle')
            case 'bank':
                return t('bankTitle')
            default:
                return tRoot('depositAccounts.list.heldTitle')
        }
    }
    const afterIdCheck = (what: DrawerSubject | null) => (
        <AfterIdCheckDrawer
            open
            onClose={close}
            title={
                isTerminalFailure && refusal.rejection.titleKey
                    ? tRoot(refusal.rejection.titleKey as never)
                    : lockedTitle(what)
            }
            refusedLine={
                isTerminalFailure
                    ? tRoot(refusalLineKey(refusal.rejection, 'verification.drawers.afterIdRefused') as never)
                    : undefined
            }
            onContactSupport={() => {
                // a refusal sends its own reason to support; the late review says only that it is late
                if (!isTerminalFailure) return support('ID check in review for over a week')
                close()
                refusal.contactSupport()
            }}
            idCheck={idCheck.gate}
            submittedAt={identity.submittedAt}
            // the start navigates: it waits for the drawer's own URL write, as `go` does
            onIdCheck={() => void close().then(what === 'qr' ? idCheck.openForQr : idCheck.open)}
        />
    )
    /** before the ID check, what has no state of its own yet opens the "after the ID check" drawer */
    const lockedOut = (word: StatusWord | null) => locked && (word === null || word === 'not_set_up')

    const resolveAccountDrawerWord = (subjectCurrency: AccountCurrency) => {
        const feature = isTransfer(subjectCurrency) ? ('local' as const) : ('bank' as const)
        const entry = accountEntry(report, feature, subjectCurrency)
        const corridor = corridorOf(subjectCurrency)
        const account = deposit.accounts[corridor]
        const rawWord = accountWord(account?.status, entry)
        const pixRoute = subjectCurrency === 'BRL' ? findPixRoute(capabilities.routes, 'deposit') : undefined
        const arsBlockedRail =
            subjectCurrency === 'ARS' &&
            entry.offered !== false &&
            (capabilities.rails?.some(
                (rail) =>
                    rail.id === railIdFor('BANK_TRANSFER_AR') && (rail.operations?.deposit ?? rail.status) === 'blocked'
            ) ??
                false)
        // A FAILED / provider-refused local rail must never read as "Getting ready" in the drawer either.
        const word: StatusWord | null =
            rawWord !== 'available' &&
            ((subjectCurrency === 'BRL' && pixDepositProviderRefused(pixRoute)) || arsBlockedRail)
                ? 'not_approved'
                : rawWord
        return { feature, entry, corridor, word }
    }

    // If a preparing rail finishes and becomes Available while the user has its waiting drawer open,
    // close the drawer cleanly (clearing URL params) so the ready row underneath is immediately tappable.
    const openAccountBecameAvailable = (() => {
        if (drawer !== 'account' || !isAccountCurrency(subject) || deposit.isLoading || capabilitiesLoading)
            return false
        const { corridor, word } = resolveAccountDrawerWord(subject)
        if (isPausedCorridor(deposit.unavailable?.[corridor]) || lockedOut(word)) return false
        return word === 'available'
    })()

    useEffect(() => {
        if (openAccountBecameAvailable) void close()
    }, [openAccountBecameAvailable, close])

    /** Show a loading sheet immediately while standing accounts are still fetching, so a tap never feels dead. */
    const loadingDrawer = (accessibleTitle: string) => (
        <Drawer open onOpenChange={(isOpen) => !isOpen && close()}>
            <DrawerContent className="py-4" accessibleTitle={accessibleTitle}>
                <div className="flex flex-col gap-4" aria-busy data-testid="verification-drawer-loading">
                    <div className="h-5 w-40 animate-pulse rounded bg-background-skeleton" />
                    <div className="h-14 w-full animate-pulse rounded bg-background-skeleton" />
                    <div className="h-14 w-full animate-pulse rounded bg-background-skeleton" />
                </div>
            </DrawerContent>
        </Drawer>
    )

    const content = () => {
        switch (drawer) {
            case 'after-id-check':
                return afterIdCheck(subject)
            case 'crypto':
                return <CryptoDrawer open onClose={close} onDeposit={() => go(CRYPTO_DEPOSIT_HREF)} />
            case 'qr': {
                const word = offeredStatusWord(report.qr)
                if (lockedOut(word)) return afterIdCheck('qr')
                return (
                    <QrPaymentsDrawer
                        open
                        onClose={close}
                        word={word}
                        providerId={entryProviderId(report.qr, { feature: 'qr', residenceIso2 })}
                        onRequestHigherLimit={openLimitIncreaseFor}
                    />
                )
            }
            case 'card': {
                const word = cardStatusWord(report.card)
                if (lockedOut(word)) return afterIdCheck('card')
                return (
                    <CardDrawer
                        open
                        onClose={close}
                        word={word}
                        providerId={entryProviderId(report.card, { feature: 'card' })}
                        since={report.card.since}
                        onStep={() => go(CARD_HREF)}
                        onContactSupport={() =>
                            support(word === 'not_approved' ? 'card not approved' : 'card waiting for over a week')
                        }
                    />
                )
            }
            case 'account': {
                if (!isAccountCurrency(subject)) return null
                if (deposit.isLoading) return loadingDrawer(lockedTitle(subject))
                const { feature, entry, corridor, word } = resolveAccountDrawerWord(subject)
                // a paused rail's accounts are not listed: a holder's account reads the pause, not "Not set up"
                if (isPausedCorridor(deposit.unavailable?.[corridor])) {
                    const route = workingAddMoneyRoute({
                        report,
                        routes: capabilities.routes,
                        residenceIso2s,
                        excludeCurrency: subject,
                        disabledMantecaCurrencies,
                    })
                    return (
                        <ClosedRowDrawer
                            closed={{
                                kind: 'paused',
                                corridor,
                                pauseReason: pauseReasonOf(deposit.unavailable?.[corridor]),
                            }}
                            onClose={close}
                            workingRoute={{ kind: route.kind, onOpen: () => go(route.href) }}
                        />
                    )
                }
                if (lockedOut(word)) return afterIdCheck(subject)
                if (!isAccountDrawerWord(word)) return null
                const request = entry.informationRequest
                const explicitNonUnified =
                    entry.state === 'action_required' &&
                    isNonUnifiedBridgeAction(entryAction(entry, resolvedNextActions) ?? entry.action)
                // the request gives the word while it waits for approval or for the answers; once answered, the
                // account drawer's own review sentence says it
                if (
                    request &&
                    !explicitNonUnified &&
                    (word === 'under_review' || word === 'action_needed') &&
                    request.state !== 'in_review'
                )
                    return (
                        <InformationRequestDrawer
                            open
                            onClose={close}
                            title={lockedTitle(subject)}
                            request={{ ...request, state: request.state }}
                            providerId={entryProviderId(entry, { feature, currency: subject, residenceIso2 })}
                            onAnswer={() => go(informationRequestHref(request.id))}
                        />
                    )
                // a review next to a working bank account needs no other way in, as in the Accounts drawer
                const route =
                    capabilitiesLoading || (word === 'under_review' && accountsModel?.hasWorkingBank)
                        ? null
                        : workingAddMoneyRoute({
                              report,
                              routes: capabilities.routes,
                              residenceIso2s,
                              excludeCurrency: subject,
                              disabledMantecaCurrencies,
                          })
                return (
                    <AccountDrawer
                        open
                        onClose={close}
                        title={lockedTitle(subject)}
                        word={word}
                        feature={feature}
                        providerId={entryProviderId(entry, { feature, currency: subject, residenceIso2 })}
                        addressStep={entry.action === RESIDENCE_ADDRESS_ACTION_KEY}
                        postalStep={isBankPostalCodeStep(entry)}
                        actionSummary={actionSummaryKey(entry, resolvedNextActions)}
                        reasonCode={entry.reason}
                        refusalKey={refusalReasonKey(entry)}
                        since={entry.since}
                        workingRoute={route ? { kind: route.kind, onOpen: () => go(route.href) } : undefined}
                        onStep={() => step(subject)}
                        onOtherWays={() => go(ADD_MONEY_HREF)}
                        onContactSupport={() =>
                            support(
                                `${subject} account ${word === 'closed' ? 'closed' : word === 'not_approved' ? 'not approved' : 'waiting for over a week'}`
                            )
                        }
                    />
                )
            }
            case 'accounts': {
                const model = accountsModel
                if (!model) return deposit.isLoading ? loadingDrawer(tRoot('depositAccounts.list.heldTitle')) : null
                if (lockedOut(model.word)) return afterIdCheck('accounts')
                const route = capabilitiesLoading
                    ? null
                    : workingAddMoneyRoute({
                          report,
                          routes: capabilities.routes,
                          residenceIso2s,
                          disabledMantecaCurrencies,
                      })
                const pixRoute = capabilities.routes?.find(
                    (route) => route.operation === 'withdraw' && route.method === 'PIX_BR'
                )
                const transferProviders: ProviderId[] = [
                    ...model.transfers.map((row) =>
                        entryProviderId(accountEntry(report, 'local', row.currency), {
                            feature: 'local',
                            currency: row.currency,
                            residenceIso2,
                        })
                    ),
                    ...(model.arsPay ? [entryProviderId(report.qr, { feature: 'qr', residenceIso2 })] : []),
                    ...(model.pixSend ? [providerIdFor(pixRoute?.provider, 'BRL')] : []),
                ].filter((id, index, all): id is ProviderId => !!id && all.indexOf(id) === index)
                return (
                    <AccountsDrawer
                        open
                        onClose={() => {
                            setBankSetup(null)
                            void close()
                        }}
                        model={model}
                        providers={{
                            accounts: entryProviderId(report.bank, { feature: 'bank', residenceIso2 }),
                            transfers: transferProviders,
                        }}
                        onLink={(link, row) => {
                            if (link === 'set-up' && row.word === 'not_set_up' && !isTransfer(row.currency))
                                setBankSetup((last) => ({ tap: (last?.tap ?? 0) + 1, corridor: row.corridor }))
                            else if (link === 'set-up') go(CLAIM_HREF(row.corridor))
                            else if (link === 'details') go(DETAILS_HREF(row.corridor))
                            else if (link === 'hub') go(BANK_HUB_PATH)
                            else if (link === 'step') step(row.currency)
                            else {
                                close()
                                setClosedRow({
                                    kind: 'paused',
                                    corridor: row.corridor,
                                    pauseReason: pauseReasonOf(deposit.unavailable?.[row.corridor]),
                                })
                            }
                        }}
                        nestedDrawer={
                            bankSetup && (
                                <BankSetupLauncher
                                    key={bankSetup.tap}
                                    nested
                                    openPage={() => {
                                        const corridor = bankSetup.corridor
                                        setBankSetup(null)
                                        go(CLAIM_HREF(corridor))
                                    }}
                                    onDone={() => setBankSetup(null)}
                                />
                            )
                        }
                        workingRoute={route ? { kind: route.kind, onOpen: () => go(route.href) } : undefined}
                        onOtherWays={() => go(ADD_MONEY_HREF)}
                        onContactSupport={() => support('more accounts')}
                        onSupportCase={() => support(model.supportCase?.about ?? 'accounts')}
                        mantecaHelp={(() => {
                            const useInAppFeature = inAppLimitIncrease.featureEnabled
                            const useInAppNudge = useInAppFeature && inAppLimitIncrease.eligible
                            const activeGeo = capNudgeGeo ?? inAppLimitIncrease.data?.geo ?? null
                            const isCloseToLimitOnly =
                                !capNudge.nudge && useInAppNudge && !!inAppLimitIncrease.data?.closeToLimit
                            const hasInAppActionableOrReview = useInAppNudge || inAppLimitIncrease.inProgress
                            // When the in-app limit-increase feature is enabled, never fall back ineligible
                            // users to the legacy Sumsub questionnaire or show a false "under review" card (R2-F29).
                            const hasNudge = useInAppFeature
                                ? (!!capNudge.nudge || isCloseToLimitOnly) && hasInAppActionableOrReview
                                : !!capNudge.nudge
                            const nudgeCurrency = capNudge.nudge?.currency ?? (activeGeo === 'BR' ? 'BRL' : 'ARS')
                            const nudgeFlow = useInAppFeature
                                ? hasNudge
                                    ? {
                                          nudge:
                                              capNudge.nudge ??
                                              (inAppLimitIncrease.inProgress
                                                  ? { currency: nudgeCurrency, state: 'under-review' as const }
                                                  : {
                                                        currency: nudgeCurrency,
                                                        state: 'raise' as const,
                                                        actionKey: 'manteca-limit-increase',
                                                    }),
                                          showsCta: useInAppNudge && !inAppLimitIncrease.inProgress,
                                          isStarting: false,
                                          error: null,
                                      }
                                    : { nudge: undefined, showsCta: false, isStarting: false, error: null }
                                : inAppLimitIncrease.isLoading
                                  ? { ...capNudge, isStarting: true }
                                  : capNudge
                            const trigger = capNudge.nudge ? ('cap_block' as const) : ('close_to_limit' as const)
                            return {
                                // the Manteca entity whose rail hit its limit or is close to it: ARS or BRL
                                providerId: hasNudge ? providerIdFor('manteca', nudgeCurrency) : null,
                                content: (
                                    <CapNudgeNotice
                                        flow={nudgeFlow}
                                        descriptionOverride={
                                            isCloseToLimitOnly
                                                ? tRoot('limits.capNudge.closeToLimitDescription')
                                                : undefined
                                        }
                                        onVerify={() => {
                                            if (inAppLimitIncrease.isLoading) return
                                            if (useInAppFeature) {
                                                if (useInAppNudge && activeGeo) {
                                                    openLimitIncreaseFor(activeGeo, trigger)
                                                }
                                            } else {
                                                void capNudge.start(close)
                                            }
                                        }}
                                    />
                                ),
                                // "Increase limits" is then the one primary; "Got it" the tertiary link
                                hasAction: hasNudge && nudgeFlow.showsCta,
                                // a failed start's message does not wait for the next visit
                                onSheetChange: capNudge.clearError,
                            }
                        })()}
                        onRequestHigherLimit={openLimitIncreaseFor}
                        onLateWait={() => support('account waiting for over a week')}
                    />
                )
            }
            default:
                return null
        }
    }

    // The URL clears immediately. Give the last sheet its closed state so Vaul
    // can finish the exit even if the underlying account data changes meanwhile.
    const sheet = content()
    const previous = useRef<ReactElement<{ open: boolean }> | null>(null)
    useLayoutEffect(() => {
        if (sheet) previous.current = sheet
    }, [sheet])
    const closing = !drawer && previous.current

    const closedRoute = closedRow
        ? workingAddMoneyRoute({
              report,
              routes: capabilities.routes,
              residenceIso2s,
              excludeCurrency: closedRowCurrency(closedRow),
              disabledMantecaCurrencies,
          })
        : undefined

    return (
        <>
            {sheet ?? (closing && cloneElement(closing, { open: false }))}
            <MantecaLimitIncreaseDrawer
                open={!!limitIncreaseOpen}
                geo={limitIncreaseGeo}
                triggerSource={limitIncreaseTrigger ?? 'user_initiated'}
                onClose={close}
            />
            {accountStep.modals}
            {idCheck.modals}
            {capNudge.sdk}
            <SumsubKycModals flow={kycFlow} />
            <ClosedRowDrawer
                closed={closedRow}
                onClose={() => setClosedRow(null)}
                workingRoute={closedRoute ? { kind: closedRoute.kind, onOpen: () => go(closedRoute.href) } : undefined}
            />
        </>
    )
}
