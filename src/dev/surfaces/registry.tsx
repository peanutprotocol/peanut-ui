'use client'

import { FinalStep } from '@/components/Setup/redesign/FinalConfirm/FinalStep'
import { VerifyStartIntro } from '@/components/Setup/redesign/VerifyStart/VerifyStartIntro'
import { TestBuildRibbonView } from '@/components/Global/TestBuildRibbon'
import { API_CONTRACT_STATES } from './api-contract-states'
import AmountInput from '@/components/Global/AmountInput'
import { StandaloneErrorSurface } from './StandaloneErrorSurface'
import { AddressLaunchModal } from '@/features/deposit-accounts/components/AddressLaunchModal'
import { ClosedRowDrawer } from '@/features/deposit-accounts/components/ClosedRowDrawer'
import { ArsSetupWaitScreen } from '@/features/paperwork-verification/components/ArsSetupWaitScreen'
import { CardResidenceAddressScreen } from '@/features/card/components/CardResidenceAddressScreen'
import { useToast } from '@/components/0_Bruddle/Toast'

/**
 * Every modal, drawer and full-screen surface in the content-taxonomy review,
 * each mounted open so the visual-shot harness can photograph it.
 *
 * A surface is either `render`able — it takes an open/visible prop we can set —
 * or `blocked`: it opens itself from live state (an API answer, a permission
 * result, a stored flag) and there is no prop to force. Those carry a reason
 * instead of a component, so the gallery says why a screen is missing rather
 * than shooting an empty page.
 */

import React, { useState } from 'react'
import { PixQrDeposit } from '@/features/pix/components/PixQrDeposit'
import { PixWithdrawOutcome } from '@/features/pix/components/PixWithdrawOutcome'
import { PixWithdrawForm } from '@/features/pix/components/PixWithdrawForm'
import type { PixDeposit, PixWithdrawDisplay } from '@/services/pix'
import { pixDepositQueryKey } from '@/features/pix/pixDepositCode'
import { useQueryClient } from '@tanstack/react-query'
import { PEANUT_API_URL } from '@/constants/general.consts'
import { DEMO_PIX_BR_CODE } from '@/constants/demo-data'
import { useTranslations } from 'next-intl'
import { SetupFlowProvider, useSetupFlowContext } from '@/features/setup/SetupFlowContext'
import { EInviteType } from '@/services/services.types'
import { clearInvite, stashAcquisitionInvite, stashInvite } from '@/utils/invite-stash'
import { SetupNotificationsPrompt } from '@/components/Notifications/SetupNotificationsModal'
import { setupScreenIds, setupSteps } from '@/components/Setup/Setup.consts'
import { SetupShell } from '@/components/Setup/redesign/shell/SetupShell'
import { setupProgress } from '@/components/Setup/redesign/shell/setupProgress'
import type { ScreenId } from '@/components/Setup/Setup.types'
import type { SetupFundingChannel, SetupPaymentChannel } from '@/features/setup/paymentChannels'
import type { SignupEntryFlow } from '@/features/setup/signup-analytics'
import { FinalConfirmScreen } from '@/components/Setup/redesign/FinalConfirm/FinalConfirmScreen'

import { PasskeySetupHelpDrawer } from '@/components/Setup/Views/PasskeySetupHelpDrawer'
import { PasskeyScreenView } from '@/components/Setup/redesign/Passkey/PasskeyScreenView'
import { previewPasskey } from './passkey-preview'
import { LoginRecoveryDrawer } from '@/components/Setup/Views/LoginRecoveryDrawer'
import ConfirmInviteModal from '@/components/Global/ConfirmInviteModal'
import EarlyUserDrawer from '@/components/Global/EarlyUserDrawer'
import EasterEggDrawer from '@/components/Global/EasterEggDrawer'
import { GuestVerificationModal } from '@/components/Global/GuestVerificationModal'
import InviteFriendsModal from '@/components/Global/InviteFriendsModal'
import UnsupportedBrowserModal from '@/components/Global/UnsupportedBrowserModal'
import { InitiateKycModal } from '@/components/Kyc/InitiateKycModal'
import { KycReverificationPendingModal } from '@/components/Kyc/KycReverificationPendingModal'
import { KycVerificationInProgressModal } from '@/components/Kyc/KycVerificationInProgressModal'
import { KycActionRequiredModal } from '@/components/Kyc/modals/KycActionRequiredModal'
import { KycFailedModal } from '@/components/Kyc/modals/KycFailedModal'
import { KycProcessingModal } from '@/components/Kyc/modals/KycProcessingModal'
import { KycRegionRestrictedModal } from '@/components/Kyc/modals/KycRegionRestrictedModal'
import { KycStatusDrawer } from '@/components/Kyc/KycStatusDrawer'
import CancelCardModal from '@/components/Card/CancelCardModal'
import CardLimitEditDrawer from '@/components/Card/CardLimitEditDrawer'
import LockCardModal from '@/components/Card/LockCardModal'
import AppleWalletRow from '@/components/Card/AppleWalletRow'
import GoogleWalletButton from '@/components/Card/GoogleWalletButton'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { BadgeDetailDrawer } from '@/components/Badges/BadgeDetailDrawer'
import { BadgeStatusDrawer } from '@/components/Badges/BadgeStatusDrawer'
import HowToDepositDrawer from '@/components/AddMoney/components/HowToDepositDrawer'
import { OnrampConfirmationModal } from '@/components/AddMoney/components/OnrampConfirmationModal'
import SupportedNetworksDrawer from '@/components/AddMoney/components/SupportedNetworksDrawer'
import ScanToDownloadModal from '@/components/Migration/ScanToDownloadModal'
import OtaUpdateModal from '@/components/Profile/components/OtaUpdateModal'
import ResidenceChangeDrawer from '@/components/Profile/views/ResidenceChangeDrawer'
import BalanceWarningDrawer from '@/components/Global/BalanceWarningDrawer'
import CancelSendLinkDrawer from '@/components/Global/CancelSendLinkDrawer'
import CameraPermissionDrawer from '@/components/Global/QRScanner/CameraPermissionDrawer'
import { QRPaymentStatusView } from '@/components/QRPay/QRPaymentStatusView'
import { SuccessViewDetailsCard } from '@/components/Global/SuccessViewComponents/SuccessViewDetailsCard'
import OfflineScreen from '@/components/Global/OfflineScreen'
import BackendErrorScreen from '@/components/Global/BackendErrorScreen'
import { UnsupportedWebViewScreen } from '@/components/Global/UnsupportedWebViewScreen'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import NoDataEmptyState from '@/components/Global/EmptyStates/NoDataEmptyState'
import { FAQsPanel } from '@/components/Global/FAQs'
import { BackupFaqDrawers } from '@/components/Profile/BackupFaqDrawers'
import { TransactionDetailsDrawer } from '@/components/TransactionDetails/TransactionDetailsDrawer'
import { ContributorsDrawer } from '@/features/payments/flows/contribute-pot/components/ContributorsDrawer'
import { personFrom } from '@/lib/person/person'
import MigrationDownloadModal from '@/components/Migration/MigrationDownloadModal'
import ActivationCTAs from '@/components/Home/ActivationCTAs'
import type { OnboardingState } from '@/utils/activation-step.utils'
import NoMoreJailDrawer from '@/components/Global/NoMoreJailDrawer'
import SendLinkActionList from '@/components/Claim/Link/SendLinkActionList'
import { ClaimErrorView } from '@/components/Claim/Generic/ClaimError.view'
import ApplicationStatusScreen from '@/components/Card/ApplicationStatusScreen'
import ConfirmWithdrawView from '@/features/withdraw/views/ConfirmWithdrawView'
import { WithdrawAmountView } from '@/features/withdraw/views/WithdrawAmountView'
import PublicProfile from '@/components/Profile/components/PublicProfile'
import NotFoundScreen from '@/components/Global/NotFoundScreen'
import { GuestPaymentMethodActionList } from './GuestPaymentMethodActionList'
import { RequestPotActionList } from '@/features/payments/flows/contribute-pot/components/RequestPotActionList'
import RhinoDepositView from '@/components/AddMoney/views/RhinoDeposit.view'
import { RequestCreatedView } from '@/components/Request/link/views/RequestCreatedView'
import { BankTransferChooserDrawer } from '@/features/payments/flows/contribute-pot/components/BankTransferChooserDrawer'
import { MantecaAccountUnavailable } from '@/components/Common/MantecaAccountUnavailable'

/**
 * A setup step exactly as /setup renders it — SetupShell around the step's own
 * entry in Setup.consts, so the stage, title, back and progress dots are the
 * app's, not the harness's. Mounting the view bare (which this harness
 * did first) drops all of that and photographs a naked form.
 */
function SetupScreen({
    screenId,
    children,
    showProgress = true,
    residenceCountry,
    nationalityCountry,
    username,
    fundingChannel,
    paymentChannel,
}: {
    screenId: ScreenId
    children?: React.ReactNode
    showProgress?: boolean
    residenceCountry?: string
    nationalityCountry?: string
    username?: string
    fundingChannel?: SetupFundingChannel
    paymentChannel?: SetupPaymentChannel
}) {
    return (
        <SetupFlowProvider masterScreenIds={setupScreenIds}>
            <SetupScreenBody
                screenId={screenId}
                showProgress={showProgress}
                residenceCountry={residenceCountry}
                nationalityCountry={nationalityCountry}
                username={username}
                fundingChannel={fundingChannel}
                paymentChannel={paymentChannel}
            >
                {children}
            </SetupScreenBody>
        </SetupFlowProvider>
    )
}
function SetupScreenBody({
    screenId,
    children,
    showProgress = true,
    residenceCountry,
    nationalityCountry,
    username,
    fundingChannel,
    paymentChannel,
}: {
    screenId: ScreenId
    children?: React.ReactNode
    showProgress?: boolean
    residenceCountry?: string
    nationalityCountry?: string
    username?: string
    fundingChannel?: SetupFundingChannel
    paymentChannel?: SetupPaymentChannel
}) {
    const {
        setSteps,
        residenceCountry: currentResidence,
        setResidenceCountry,
        nationalityCountry: currentNationality,
        setNationalityCountry,
        username: currentUsername,
        setUsername,
        fundingChannel: currentFunding,
        setFundingChannel,
        paymentChannel: currentPayment,
        setPaymentChannel,
    } = useSetupFlowContext()
    React.useLayoutEffect(() => setSteps(setupSteps), [setSteps])
    React.useLayoutEffect(() => {
        if (residenceCountry) setResidenceCountry(residenceCountry)
        if (nationalityCountry) setNationalityCountry(nationalityCountry)
        if (username) setUsername(username)
        if (fundingChannel) setFundingChannel(fundingChannel)
        if (paymentChannel) setPaymentChannel(paymentChannel)
    }, [
        residenceCountry,
        setResidenceCountry,
        nationalityCountry,
        setNationalityCountry,
        username,
        setUsername,
        fundingChannel,
        setFundingChannel,
        paymentChannel,
        setPaymentChannel,
        currentResidence,
        currentNationality,
        currentUsername,
        currentFunding,
        currentPayment,
    ])
    const step = setupSteps.find((entry) => entry.screenId === screenId)
    if (
        !step ||
        (residenceCountry && currentResidence !== residenceCountry) ||
        (nationalityCountry && currentNationality !== nationalityCountry) ||
        (username && currentUsername !== username) ||
        (fundingChannel && currentFunding !== fundingChannel) ||
        (paymentChannel && currentPayment !== paymentChannel)
    )
        return null
    const View = step.component
    const dots = setupProgress(setupSteps, step.screenId)
    return (
        <SetupShell screenId={step.screenId} showBackButton={step.showBackButton} progress={showProgress ? dots : null}>
            {children ?? <View />}
        </SetupShell>
    )
}

/** What a redesigned sign-up step reads from the flow before it mounts (a username from 02, a residence from 07, …). */
type RedesignSeed = {
    username?: string
    residenceCountry?: string
    nationalityCountry?: string
    fundingChannel?: SetupFundingChannel
    paymentChannel?: SetupPaymentChannel
    inviteSelection?: string
    /** An invite link the person opened before sign-up: the inviter it names. */
    inviteLink?: string
    /** An invite page the person only viewed (a passive stash): the inviter it names. */
    acquisitionLink?: string
    notificationEmail?: string
    signupCompleted?: boolean
    signupEntryFlow?: SignupEntryFlow
}

/**
 * One redesigned sign-up step for the screen library and the visual gate (mono
 * _temp/signup-redesign/r2/r9/build/gate): SetupShell around the step's entry in Setup.consts, with the flow
 * seeded first, so the step renders the state a fixture asks for instead of an empty flow. `finishRoute` is
 * /setup/finish: the final screen with its "Log out" line.
 */
function RedesignStepSurface({
    screenId,
    seed = {},
    finishRoute = false,
}: {
    screenId: ScreenId
    seed?: RedesignSeed
    finishRoute?: boolean
}) {
    return (
        <SetupFlowProvider masterScreenIds={setupScreenIds}>
            <RedesignStepBody screenId={screenId} seed={seed} finishRoute={finishRoute} />
        </SetupFlowProvider>
    )
}
function RedesignStepBody({
    screenId,
    seed,
    finishRoute,
}: {
    screenId: ScreenId
    seed: RedesignSeed
    finishRoute: boolean
}) {
    const flow = useSetupFlowContext()
    const [seeded, setSeeded] = useState(false)
    // the stash lives in localStorage, so it leaves with the surface and the next surface starts clean
    React.useLayoutEffect(() => {
        if (seed.inviteLink) stashInvite(seed.inviteLink, EInviteType.PAYMENT_LINK)
        else if (seed.acquisitionLink) stashAcquisitionInvite(seed.acquisitionLink)
        else return
        return clearInvite
    }, [seed.inviteLink, seed.acquisitionLink])
    // Seed once, before the first paint of the step: a step that reads an empty flow on mount (02's check, 07's
    // prefill) would otherwise start from the wrong state.
    React.useLayoutEffect(() => {
        if (seeded) return
        flow.setSteps(setupSteps)
        if (seed.username) flow.setUsername(seed.username)
        if (seed.residenceCountry) flow.setResidenceCountry(seed.residenceCountry)
        if (seed.nationalityCountry) flow.setNationalityCountry(seed.nationalityCountry)
        if (seed.fundingChannel) flow.setFundingChannel(seed.fundingChannel)
        if (seed.paymentChannel) flow.setPaymentChannel(seed.paymentChannel)
        if (seed.inviteSelection) flow.setInviteSelection(seed.inviteSelection)
        if (seed.notificationEmail) flow.setNotificationEmail(seed.notificationEmail)
        if (seed.signupEntryFlow) flow.setSignupEntryFlow(seed.signupEntryFlow)
        if (seed.signupCompleted) flow.setSignupCompleted(true)
        setSeeded(true)
    }, [flow, seed, seeded])
    const step = setupSteps.find((entry) => entry.screenId === screenId)
    if (!seeded || !step) return null
    const View = step.component
    const dots = setupProgress(setupSteps, step.screenId)
    return (
        <SetupShell
            screenId={finishRoute ? 'sign-test-transaction' : step.screenId}
            showBackButton={step.showBackButton && !finishRoute}
            progress={!seed.signupCompleted && !finishRoute ? dots : null}
        >
            {/* as /setup passes it: without it 11 treats the demo account as a log-in and leaves for /home */}
            {finishRoute ? <FinalConfirmScreen showLogout onComplete={noop} /> : <View onComplete={noop} />}
        </SetupShell>
    )
}

/** verified, funded, card and QR open: the first-payment row opens the chooser */
const FUNDED_CARD_ONBOARDING: OnboardingState = {
    verify: 'done',
    addMoneyDone: true,
    firstPaymentDone: false,
    firstPaymentRoute: 'card_qr',
    step: 'first_payment',
}
const noop = () => {}

/**
 * 12 needs a completed sign-up in the flow context; it then redirects on its own after 4.5 s, as on /setup. With
 * Verify identity and Remind me later, its Verify identity opens the Verify start, as on /setup.
 */
function CompletedCelebration() {
    const { signupCompleted, setSignupCompleted } = useSetupFlowContext()
    React.useLayoutEffect(() => setSignupCompleted(true), [setSignupCompleted])
    // FinalStep shows the final confirm until sign-up completes, and that screen sends a signed-in user Home
    return signupCompleted ? <FinalStep /> : null
}

const asyncNoop = async () => {}

/**
 * `/dev/*` deliberately removes AppShell's page padding so the gallery can
 * stage drawers and overlays edge-to-edge. Full app-page surfaces still need
 * the production horizontal frame, otherwise their `w-full` content is
 * captured against the viewport instead of the app's content column.
 */
function AppPageSurface({ children }: { children: React.ReactNode }) {
    return (
        <div className="min-h-inherit w-full px-4">
            <div data-testid="app-page-surface-content" className="mx-auto min-h-inherit w-full max-w-md">
                {children}
            </div>
        </div>
    )
}

// the deposit card after the pay-request-pot-partial-success fixture's short
// deposit, without its tap and 15 s deposit poll
function RequestPotPartialSurface() {
    const t = useTranslations('payment')
    return (
        <AppPageSurface>
            <RhinoDepositView
                headerTitle={t('headers.pay')}
                chainType="EVM"
                setChainType={noop}
                depositAddressData={{
                    depositAddress: '0xdec0debad1dec0debad1dec0debad1dec0debad1',
                    minDepositLimitUsd: 1,
                    maxDepositLimitUsd: 10000,
                    supportedChains: [],
                }}
                isDepositAddressDataLoading={false}
                onSuccess={noop}
                amount={58.51}
                shortDeposit={{ received: '33', asked: '58.51' }}
                onDone={noop}
            />
        </AppPageSurface>
    )
}

function MantecaAccountUnavailableSurface({ action }: { action: 'deposit' | 'withdraw' }) {
    const tAddMoney = useTranslations('addMoney')
    const tNav = useTranslations('navigation')
    return (
        <AppPageSurface>
            <MantecaAccountUnavailable
                title={action === 'deposit' ? tAddMoney('title') : tNav('withdraw')}
                countryCode={action === 'deposit' ? 'BR' : 'AR'}
                onBack={noop}
                onSupport={noop}
            />
        </AppPageSurface>
    )
}

// the code screen right after POST /pix/deposit, with ten minutes on the clock: the
// create seeds the deposit's query, as the flow does, so no read is needed to draw it
function PixDepositSurface() {
    const queryClient = useQueryClient()
    useState(() =>
        queryClient.setQueryData(pixDepositQueryKey('demo-pix-deposit'), {
            provider: 'avenia',
            intentId: 'demo-pix-deposit',
            status: 'AWAITING_USER_ACTION',
            codePayable: true,
            pixReceived: false,
            brCode: DEMO_PIX_BR_CODE,
            amountBrl: '100.00',
            usdcAmount: '17.940500',
            fixedFeeBrl: '0.75',
            expiresAt: new Date(Date.now() + 9 * 60_000 + 12_000).toISOString(),
            payerCpfMasked: '111.***.***-35',
        } satisfies PixDeposit)
    )
    return (
        <AppPageSurface>
            <PixQrDeposit
                intentId="demo-pix-deposit"
                onBack={noop}
                onDone={noop}
                onNewDeposit={noop}
                onOtherMethod={noop}
                onComplete={noop}
            />
        </AppPageSurface>
    )
}

// the withdrawal this session signed, for the last step's in-memory destination
const PIX_SURFACE_DISPLAY: PixWithdrawDisplay = {
    amountBrl: '503.00',
    pixKey: '11144477735',
    ownAccount: true,
    holderTaxIdMasked: null,
    holderName: 'Ana Souza',
    bankName: 'Banco Inter',
    withdrawUsd: '92.504310',
    rate: '5.445692',
    fixedFeeBrl: '0.75',
    arrivalEstimateSeconds: 60,
    provider: 'Avenia',
}

// the last step right after the signature: the destination comes from what was signed. `pastArrival`
// quotes a zero arrival time, so the loader gives way to "on its way" at once, as a slow bank would.
function PixWithdrawOutcomeSurface({
    unnamed = false,
    pastArrival = false,
}: {
    unnamed?: boolean
    pastArrival?: boolean
}) {
    const display = {
        ...PIX_SURFACE_DISPLAY,
        ...(unnamed && { bankName: null, holderName: null }),
        ...(pastArrival && { arrivalEstimateSeconds: 0 }),
    }
    return (
        <AppPageSurface>
            <PixWithdrawOutcome
                title="Withdraw"
                intentId="fixture-pix-withdrawal"
                providerId="avenia-br"
                sent={{ phase: 'funded', display }}
                onStartAgain={noop}
                onDone={noop}
            />
        </AppPageSurface>
    )
}

// the form once Confirm opened the ticket: a moved quote, or one that lapsed before the signature
function PixWithdrawFormSurface({ variant }: { variant: 'quote-moved' | 'after-init' }) {
    const t = useTranslations('pix.withdraw')
    const error =
        variant === 'quote-moved'
            ? { message: t('quoteMoved'), priority: 'attention' as const }
            : { message: `${t('errors.quoteExpired')} ${t('errors.afterInit')}` }
    return (
        <AppPageSurface>
            <PixWithdrawForm
                title="Withdraw"
                onBack={noop}
                recipient={{
                    pixKey: PIX_SURFACE_DISPLAY.pixKey,
                    holderName: PIX_SURFACE_DISPLAY.holderName,
                    bankName: PIX_SURFACE_DISPLAY.bankName,
                    taxIdMasked: null,
                    ownAccount: PIX_SURFACE_DISPLAY.ownAccount,
                }}
                save={{
                    savedName: null,
                    isOffered: true,
                    checked: true,
                    nickname: 'Ana Souza',
                    setChecked: noop,
                    setNickname: noop,
                }}
                amount={{
                    seed: { amount: PIX_SURFACE_DISPLAY.amountBrl, denomination: 'BRL' },
                    price: Number(PIX_SURFACE_DISPLAY.amountBrl) / Number(PIX_SURFACE_DISPLAY.withdrawUsd),
                    pending: false,
                    isLoading: false,
                    isError: false,
                    onRetry: noop,
                    // the opened withdrawal keeps its amount
                    disabled: true,
                    walletBalance: '100',
                    onBrlChange: noop,
                    onUsdChange: noop,
                    onBalanceFilled: noop,
                    onAmountTyped: noop,
                }}
                display={PIX_SURFACE_DISPLAY}
                total="$92.50"
                providerId="avenia-br"
                error={error}
                isSubmitting={false}
                canConfirm={variant === 'quote-moved'}
                onConfirm={noop}
            />
        </AppPageSurface>
    )
}

function WithdrawReviewSurface({ isProcessing = false }: { isProcessing?: boolean }) {
    return (
        <AppPageSurface>
            <ConfirmWithdrawView
                amount="50"
                token={
                    {
                        address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
                        symbol: 'USDC',
                        decimals: 6,
                    } as React.ComponentProps<typeof ConfirmWithdrawView>['token']
                }
                chain={
                    { chainId: 'solana', networkName: 'Solana' } as React.ComponentProps<
                        typeof ConfirmWithdrawView
                    >['chain']
                }
                toAddress="11111111111111111111111111111111"
                onConfirm={noop}
                onBack={noop}
                insufficientBalance
                isProcessing={isProcessing}
            />
        </AppPageSurface>
    )
}

const QR_PAY_SURFACE_PAYMENT = { merchantName: 'PADARIA CENTRAL', amount: 'R$ 55', usdAmount: '$10' }

function CardInformationSurface({
    actions,
    failed = false,
}: {
    actions: Array<'provideTaxId' | 'provideBirthDate'>
    failed?: boolean
}) {
    const t = useTranslations('card')
    return (
        <AppPageSurface>
            <ApplicationStatusScreen
                variant="requires-info"
                informationActions={actions.map((key) => ({
                    key,
                    kind: key === 'provideTaxId' ? 'taxId' : 'birthDate',
                    label: t(key),
                    onClick: noop,
                }))}
                uploadError={failed ? t('informationStartFailed') : undefined}
                onContactSupport={noop}
                onPrev={noop}
            />
        </AppPageSurface>
    )
}

function WithdrawAmountErrorSurface() {
    const t = useTranslations('withdraw')
    const tNav = useTranslations('navigation')
    return (
        <AppPageSurface>
            <WithdrawAmountView
                pageTitle={tNav('withdraw')}
                heading={t('amountToWithdraw')}
                initialAmount="0.01"
                walletBalance="50.00"
                balanceFillAmount={50}
                onBalanceFilled={noop}
                onAmountChange={noop}
                onBack={noop}
                onContinue={noop}
                continueDisabled
                error={{ showError: true, errorMessage: t('errors.minWithdrawAmount', { amount: 2 }) }}
                isCryptoWithdraw={false}
            />
        </AppPageSurface>
    )
}

import { AvatarPicker } from '@/components/Avatar/AvatarPicker'
import ProvideEmailStep from '@/components/Kyc/ProvideEmailStep'
import { BridgeTosStep } from '@/components/Kyc/BridgeTosStep'
import KycPrepChecklist from '@/components/Kyc/KycPrepChecklist'
import { RejectLabelsList } from '@/components/Kyc/RejectLabelsList'
import { KycActionRequired } from '@/components/Kyc/states/KycActionRequired'
import RateUnavailable from '@/components/Global/RateUnavailable'
import LimitsWarningCard from '@/features/limits/components/LimitsWarningCard'
import { SETUP_REDESIGN_SURFACES, SURFACE_META, type SurfaceMeta } from './list'
import { PasskeyHelpA, PasskeyHelpB, PasskeyHelpC, PasskeyHelpD } from './options/PasskeyHelpOptions'
import QRBottomDrawer from '@/components/Global/QRBottomDrawer'
import { REFERRAL_SOURCES } from '@/constants/analytics.consts'

export type Surface = SurfaceMeta & {
    /** Mounted open. Absent when `blocked` explains why it cannot be. */
    render?: () => React.ReactNode
    /** Opened by flipping a ModalsContext flag rather than a prop. */
    modalsContextFlag?: 'signIn' | 'support' | 'qrScanner'
}

function AddressLaunchSurface({ bank, loading }: { bank: boolean; loading: boolean }) {
    const tBank = useTranslations('depositAccounts')
    const tKyc = useTranslations('kyc')
    return bank ? (
        <AddressLaunchModal
            visible
            loading={loading}
            error={loading ? null : tBank('gate.actFailed')}
            terminal={false}
            onClose={noop}
            onRetry={noop}
            onContactSupport={noop}
        />
    ) : (
        <AppPageSurface>
            <CardResidenceAddressScreen
                state="required"
                loading={loading}
                error={loading ? null : tKyc('errorStartActionFailed')}
                onBack={noop}
                onStart={noop}
                onRefresh={noop}
            />
        </AppPageSurface>
    )
}

function DepositAddressSubmittedToastSurface() {
    const t = useTranslations('depositAccounts.gate')
    const { info, dismiss } = useToast()
    const message = t('addressSent')
    React.useEffect(() => {
        const id = info(message, { duration: 'persistent' })
        return () => dismiss(id)
    }, [message, info, dismiss])
    return null
}

export const SURFACES: Record<string, Surface> = {
    'deposit-card-state-blocked': {
        ...SURFACE_META['deposit-card-state-blocked'],
        render: () => (
            <ClosedRowDrawer closed={{ kind: 'card-restricted', reason: 'geo-blocked' }} onClose={() => {}} />
        ),
    },
    'deposit-residence-door': {
        ...SURFACE_META['deposit-residence-door'],
        render: () => <ClosedRowDrawer closed={{ kind: 'residence', corridor: 'PIX_BR' }} onClose={() => {}} />,
    },
    'deposit-pix-route-residence': {
        ...SURFACE_META['deposit-pix-route-residence'],
        render: () => <ClosedRowDrawer closed={{ kind: 'pix-route' }} onClose={() => {}} />,
    },
    'deposit-account-limit-held': {
        ...SURFACE_META['deposit-account-limit-held'],
        render: () => (
            <ClosedRowDrawer
                closed={{ kind: 'account-limit', limit: 2 }}
                onClose={() => {}}
                heldAccounts={['SEPA_EU', 'ACH_US']}
                onOpenAccount={() => {}}
            />
        ),
    },
    'deposit-address-launch-loading': {
        ...SURFACE_META['deposit-address-launch-loading'],
        render: () => <AddressLaunchSurface bank loading />,
    },
    'deposit-address-launch-error': {
        ...SURFACE_META['deposit-address-launch-error'],
        render: () => <AddressLaunchSurface bank loading={false} />,
    },
    'deposit-address-submitted-toast': {
        ...SURFACE_META['deposit-address-submitted-toast'],
        render: () => <DepositAddressSubmittedToastSurface />,
    },
    'card-address-launch-loading': {
        ...SURFACE_META['card-address-launch-loading'],
        render: () => <AddressLaunchSurface bank={false} loading />,
    },
    'card-address-launch-error': {
        ...SURFACE_META['card-address-launch-error'],
        render: () => <AddressLaunchSurface bank={false} loading={false} />,
    },
    'card-address-unavailable': {
        ...SURFACE_META['card-address-unavailable'],
        render: () => (
            <AppPageSurface>
                <CardResidenceAddressScreen
                    state="unavailable"
                    loading={false}
                    onBack={noop}
                    onStart={noop}
                    onRefresh={noop}
                />
            </AppPageSurface>
        ),
    },
    'standalone-error-card': {
        ...SURFACE_META['standalone-error-card'],
        render: () => (
            <AppPageSurface>
                <StandaloneErrorSurface kind="card" />
            </AppPageSurface>
        ),
    },
    'standalone-error-card-recovery': {
        ...SURFACE_META['standalone-error-card-recovery'],
        render: () => (
            <AppPageSurface>
                <StandaloneErrorSurface kind="card-recovery" />
            </AppPageSurface>
        ),
    },
    'standalone-error-claim': {
        ...SURFACE_META['standalone-error-claim'],
        render: () => (
            <AppPageSurface>
                <StandaloneErrorSurface kind="claim" />
            </AppPageSurface>
        ),
    },
    'standalone-error-send': {
        ...SURFACE_META['standalone-error-send'],
        render: () => (
            <AppPageSurface>
                <StandaloneErrorSurface kind="send" />
            </AppPageSurface>
        ),
    },
    'standalone-error-withdraw': {
        ...SURFACE_META['standalone-error-withdraw'],
        render: () => (
            <AppPageSurface>
                <StandaloneErrorSurface kind="withdraw" />
            </AppPageSurface>
        ),
    },
    'standalone-error-wallet-recovery': {
        ...SURFACE_META['standalone-error-wallet-recovery'],
        render: () => <StandaloneErrorSurface kind="wallet-recovery" />,
    },
    ...Object.fromEntries(
        Object.entries(API_CONTRACT_STATES).map(([id, state]) => [
            id,
            {
                ...SURFACE_META[id],
                render: () => <TestBuildRibbonView branch="test/kyc-contract" api={state.api} />,
            },
        ])
    ),
    'numeric-request-amount-4000': {
        ...SURFACE_META['numeric-request-amount-4000'],
        render: () => (
            <AppPageSurface>
                <AmountInput setPrimaryAmount={noop} showSlider maxAmount={4000} defaultSliderSuggestedAmount={4000} />
            </AppPageSurface>
        ),
    },
    'numeric-request-rate-unavailable': {
        ...SURFACE_META['numeric-request-rate-unavailable'],
        render: () => (
            <AppPageSurface>
                <AmountInput
                    initialAmount="4000"
                    setPrimaryAmount={noop}
                    primaryDenomination={{ symbol: 'USDC', price: 1, decimals: 6 }}
                    secondaryDenomination={{ symbol: 'EUR', price: 0, decimals: 2 }}
                />
            </AppPageSurface>
        ),
    },
    'numeric-request-amount-invalid': {
        ...SURFACE_META['numeric-request-amount-invalid'],
        render: () => (
            <AppPageSurface>
                <AmountInput initialAmount="Infinity" setPrimaryAmount={noop} showSlider maxAmount={4000} />
            </AppPageSurface>
        ),
    },
    '01-a-landing': {
        ...SURFACE_META['01-a-landing'],
        render: () => <SetupScreen screenId="landing" />,
    },

    '03-c-residence-congrats': {
        ...SURFACE_META['03-c-residence-congrats'],
        render: () => <SetupScreen screenId="payment-plan" residenceCountry="PT" />,
    },
    '03-h-funding-methods': {
        ...SURFACE_META['03-h-funding-methods'],
        render: () => <SetupScreen screenId="payment-plan" residenceCountry="BR" />,
    },
    '03-i-payment-methods': {
        ...SURFACE_META['03-i-payment-methods'],
        render: () => <SetupScreen screenId="payment-plan" residenceCountry="BR" />,
    },
    '03-j-funding-methods-argentina': {
        ...SURFACE_META['03-j-funding-methods-argentina'],
        render: () => <SetupScreen screenId="payment-plan" residenceCountry="AR" />,
    },
    '03-k-funding-pix-chosen': {
        ...SURFACE_META['03-k-funding-pix-chosen'],
        render: () => <SetupScreen screenId="payment-plan" residenceCountry="BR" fundingChannel="brlBank" />,
    },
    '03-a-residence-select': {
        ...SURFACE_META['03-a-residence-select'],
        render: () => <SetupScreen screenId="residence" />,
    },
    '03-b-residence-compare': {
        ...SURFACE_META['03-b-residence-compare'],
        // as on /setup: 07 with two countries, then its Continue opens the comparison (shotClickTestId)
        render: () => (
            <RedesignStepSurface screenId="residence" seed={{ residenceCountry: 'PT', nationalityCountry: 'BR' }} />
        ),
    },

    '05-a-signtesttransaction': {
        ...SURFACE_META['05-a-signtesttransaction'],
        // /setup/finish: 11 with its "Log out" line
        render: () => <RedesignStepSurface screenId="advantage-control" finishRoute />,
    },
    '05-b-signtesttransaction-network-busy': {
        ...SURFACE_META['05-b-signtesttransaction-network-busy'],
    },
    '06-b-invite': {
        ...SURFACE_META['06-b-invite'],
        render: () => <SetupScreen screenId="invite" />,
    },
    '06-a-signup': {
        ...SURFACE_META['06-a-signup'],
        render: () => <SetupScreen screenId="signup" />,
    },
    '06-c-passkey': {
        ...SURFACE_META['06-c-passkey'],
        render: () => (
            <SetupScreen
                screenId="passkey"
                username="kimchi"
                residenceCountry="PT"
                nationalityCountry="PT"
                fundingChannel="bank"
                paymentChannel="card"
            />
        ),
    },
    '02-b-advantage-card': {
        ...SURFACE_META['02-b-advantage-card'],
        render: () => <SetupScreen screenId="advantage-card" />,
    },

    '04-b-advantage-fees': {
        ...SURFACE_META['04-b-advantage-fees'],
        render: () => <SetupScreen screenId="advantage-fees" />,
    },
    '07-c-notification-email': {
        ...SURFACE_META['07-c-notification-email'],
        render: () => <SetupScreen screenId="notification-email" />,
    },
    '07-d-notification-settings': {
        ...SURFACE_META['07-d-notification-settings'],
        render: () => <SetupScreen screenId="notification-permission" />,
    },
    '07-e-setup-celebration': {
        ...SURFACE_META['07-e-setup-celebration'],
        render: () => (
            <SetupScreen screenId="advantage-control" showProgress={false}>
                <CompletedCelebration />
            </SetupScreen>
        ),
    },
    '07-f-setup-verify-start': {
        ...SURFACE_META['07-f-setup-verify-start'],
        // /verify's intro for a new user: the questions, then the ID photo
        render: () => <VerifyStartIntro controlScreen="steps-overview" questions onVerify={noop} onLater={noop} />,
    },
    '07-b-advantage-control': {
        ...SURFACE_META['07-b-advantage-control'],
        render: () => <RedesignStepSurface screenId="advantage-control" seed={{ username: 'luckyotter' }} />,
    },
    '08-a-passkeysetuphelpmodal': {
        ...SURFACE_META['08-a-passkeysetuphelpmodal'],
        render: () => (
            <PasskeySetupHelpDrawer
                visible
                onClose={noop}
                onRetry={noop}
                errorName="NotAllowedError"
                platform="android"
            />
        ),
    },
    '08-b-loginrecoverydrawer': {
        ...SURFACE_META['08-b-loginrecoverydrawer'],
        render: () => (
            <LoginRecoveryDrawer
                visible
                onClose={noop}
                onRetry={noop}
                onSignUp={noop}
                onSupport={noop}
                platform="ios"
            />
        ),
    },
    '08-c-loginrecoverydrawer-web': {
        ...SURFACE_META['08-c-loginrecoverydrawer-web'],
        render: () => <LoginRecoveryDrawer visible onClose={noop} onRetry={noop} onSupport={noop} platform="web" />,
    },
    '10-a-confirminvitemodal': {
        ...SURFACE_META['10-a-confirminvitemodal'],
        render: () => (
            <ConfirmInviteModal
                isOpen
                onClose={noop}
                username="maria"
                handleLoseInvite={noop}
                handleContinueWithPeanut={noop}
            />
        ),
    },
    '11-a-earlyusermodal': {
        // self-opens off user.showEarlyUserModal — the early-user fixture stubs it true
        ...SURFACE_META['11-a-earlyusermodal'],
        render: () => (
            <EarlyUserDrawer
                presentation="drawer"
                askId="early-user"
                onActed={noop}
                onDismissed={noop}
                onSnoozed={noop}
            />
        ),
    },
    '12-a-eastereggmodal': {
        ...SURFACE_META['12-a-eastereggmodal'],
        render: () => <EasterEggDrawer visible onClose={noop} countryCode="AQ" />,
    },
    '13-a-guestloginmodal': {
        ...SURFACE_META['13-a-guestloginmodal'],
        modalsContextFlag: 'signIn',
    },
    '14-a-guestverificationmodal': {
        ...SURFACE_META['14-a-guestverificationmodal'],
        render: () => (
            <GuestVerificationModal
                isOpen
                onClose={noop}
                description="The sender can't send to a bank yet. Claim another way, or create and verify an account to receive it in your bank."
                secondaryCtaLabel="Claim another way"
            />
        ),
    },
    '15-a-invitefriendsmodal': {
        ...SURFACE_META['15-a-invitefriendsmodal'],
        render: () => <InviteFriendsModal visible onClose={noop} username="demo" />,
    },
    '17-a-nomorejailmodal': {
        ...SURFACE_META['17-a-nomorejailmodal'],
        // opens off sessionStorage showNoMoreJailModal, which the spec seeds
        render: () => <NoMoreJailDrawer />,
    },
    '18-a-reconsentmodal': {
        ...SURFACE_META['18-a-reconsentmodal'],
    },
    '19-a-unsupportedbrowsermodal': {
        ...SURFACE_META['19-a-unsupportedbrowsermodal'],
        render: () => <UnsupportedBrowserModal visible allowClose />,
    },
    '20-a-setupnotificationsmodal': {
        ...SURFACE_META['20-a-setupnotificationsmodal'],
        render: () => <SetupNotificationsPrompt visible onAllow={noop} onClose={noop} />,
    },
    '22-b-initiatekycmodal': {
        ...SURFACE_META['22-b-initiatekycmodal'],
        render: () => <InitiateKycModal visible onClose={noop} onVerify={noop} />,
    },
    '23-b-kycreverificationpendingmodal': {
        ...SURFACE_META['23-b-kycreverificationpendingmodal'],
        render: () => <KycReverificationPendingModal isOpen onClose={noop} />,
    },
    '24-b-kycverificationinprogressmodal': {
        ...SURFACE_META['24-b-kycverificationinprogressmodal'],
        render: () => <KycVerificationInProgressModal isOpen onClose={noop} />,
    },
    '24-c-kyctaxidsubmitted': {
        ...SURFACE_META['24-c-kyctaxidsubmitted'],
        render: () => <KycVerificationInProgressModal isOpen onClose={noop} phase="submitted" />,
    },
    '24-c-kyc-ready-ars-action': {
        ...SURFACE_META['24-c-kyc-ready-ars-action'],
        render: () => (
            <KycVerificationInProgressModal
                isOpen
                onClose={noop}
                phase="complete"
                completionNotice={{ kind: 'action', currencies: ['ARS'] }}
            />
        ),
    },
    '24-d-kyc-ready-bank-review': {
        ...SURFACE_META['24-d-kyc-ready-bank-review'],
        render: () => (
            <KycVerificationInProgressModal
                isOpen
                onClose={noop}
                phase="complete"
                completionNotice={{ kind: 'review', currencies: ['EUR'] }}
            />
        ),
    },
    '24-e-kyc-document-received': {
        ...SURFACE_META['24-e-kyc-document-received'],
        render: () => <KycVerificationInProgressModal isOpen onClose={noop} isProviderRequest />,
    },
    '25-b-kycactionrequiredmodal': {
        ...SURFACE_META['25-b-kycactionrequiredmodal'],
        render: () => (
            <KycActionRequiredModal
                visible
                onClose={noop}
                onResubmit={noop}
                rejectLabels={['PROBLEMATIC_APPLICANT_DATA']}
            />
        ),
    },
    '26-b-kycfailedmodal': {
        ...SURFACE_META['26-b-kycfailedmodal'],
        render: () => <KycFailedModal visible onClose={noop} onRetry={noop} rejectType="RETRY" />,
    },
    '27-b-kycprocessingmodal': {
        ...SURFACE_META['27-b-kycprocessingmodal'],
        render: () => <KycProcessingModal visible onClose={noop} />,
    },
    '28-b-kycregionrestrictedmodal': {
        ...SURFACE_META['28-b-kycregionrestrictedmodal'],
        render: () => <KycRegionRestrictedModal visible onClose={noop} />,
    },
    '29-b-kycstatusdrawer': {
        ...SURFACE_META['29-b-kycstatusdrawer'],
        render: () => <KycStatusDrawer isOpen onClose={noop} />,
    },
    '32-c-cancelcardmodal': {
        ...SURFACE_META['32-c-cancelcardmodal'],
        render: () => <CancelCardModal cardId="demo-card" isOpen onClose={noop} />,
    },
    '33-c-cardlimiteditmodal': {
        ...SURFACE_META['33-c-cardlimiteditmodal'],
        render: () => (
            // perauthorization is the only frequency the product surfaces
            <CardLimitEditDrawer
                cardId="demo-card"
                frequency="perAuthorization"
                label="Per transaction"
                initialAmountCents={50000}
                isOpen
                onClose={noop}
            />
        ),
    },
    '34-c-lockcardmodal': {
        ...SURFACE_META['34-c-lockcardmodal'],
        render: () => <LockCardModal cardId="demo-card" mode="lock" isOpen onClose={noop} />,
    },
    '35-c-googlewalletbutton': {
        ...SURFACE_META['35-c-googlewalletbutton'],
        render: () => (
            <AppPageSurface>
                <div className="flex flex-col gap-6">
                    <TitleBlock title="Add to Google Wallet" />
                    <GoogleWalletButton isAdding={false} onClick={noop} />
                </div>
            </AppPageSurface>
        ),
    },
    '35-c-googlewalletbutton-adding': {
        ...SURFACE_META['35-c-googlewalletbutton-adding'],
        render: () => (
            <AppPageSurface>
                <div className="flex flex-col gap-6">
                    <TitleBlock title="Add to Google Wallet" />
                    <GoogleWalletButton isAdding onClick={noop} />
                </div>
            </AppPageSurface>
        ),
    },
    '35-c-applewalletrow': {
        ...SURFACE_META['35-c-applewalletrow'],
        render: () => (
            <AppPageSurface>
                <div className="flex flex-col gap-6">
                    <TitleBlock title="Add to Apple Wallet" />
                    <AppleWalletRow isAdding={false} onClick={noop} />
                </div>
            </AppPageSurface>
        ),
    },
    '35-c-applewalletrow-adding': {
        ...SURFACE_META['35-c-applewalletrow-adding'],
        render: () => (
            <AppPageSurface>
                <div className="flex flex-col gap-6">
                    <TitleBlock title="Add to Apple Wallet" />
                    <AppleWalletRow isAdding onClick={noop} />
                </div>
            </AppPageSurface>
        ),
    },
    '36-c-badgedetailmodal': {
        ...SURFACE_META['36-c-badgedetailmodal'],
        render: () => (
            // a real badge with avatar art, so the gallery shows the
            // "What you get" box
            <BadgeDetailDrawer
                isOpen
                onClose={noop}
                code="BETA_TESTER"
                title="Beta Tester"
                description="You broke things so others don't have to."
                logo={`${PEANUT_API_URL}/badges/art/beta_tester.09487e5b3f85.svg`}
            />
        ),
    },
    '37-c-badgestatusdrawer': {
        ...SURFACE_META['37-c-badgestatusdrawer'],
        render: () => (
            <BadgeStatusDrawer
                isOpen
                onClose={noop}
                badge={{
                    code: 'first-invite',
                    name: 'First Invite',
                    description: 'You invited your first friend to Peanut.',
                    iconUrl: `${PEANUT_API_URL}/badges/art/first_invite.541be43d82b9.svg`,
                    earnedAt: '2026-08-01T10:00:00.000Z',
                }}
            />
        ),
    },
    '38-c-howtodepositmodal': {
        ...SURFACE_META['38-c-howtodepositmodal'],
        render: () => <HowToDepositDrawer visible onClose={noop} />,
    },
    '39-c-onrampconfirmationmodal': {
        ...SURFACE_META['39-c-onrampconfirmationmodal'],
        render: () => <OnrampConfirmationModal visible onClose={noop} onConfirm={noop} />,
    },
    '40-c-supportednetworksmodal': {
        ...SURFACE_META['40-c-supportednetworksmodal'],
        render: () => <SupportedNetworksDrawer visible onClose={noop} />,
    },
    '41-c-migrationdownloadmodal': {
        ...SURFACE_META['41-c-migrationdownloadmodal'],
        render: () => (
            <MigrationDownloadModal
                presentation="modal"
                askId="install-app"
                onActed={noop}
                onDismissed={noop}
                onSnoozed={noop}
            />
        ),
    },
    '43-c-scantodownloadmodal': {
        ...SURFACE_META['43-c-scantodownloadmodal'],
        render: () => <ScanToDownloadModal visible onClose={noop} surface="home_banner" />,
    },
    '44-c-otaupdatemodal': {
        ...SURFACE_META['44-c-otaupdatemodal'],
        render: () => <OtaUpdateModal visible onClose={noop} />,
    },
    '45-c-residencechangemodal': {
        ...SURFACE_META['45-c-residencechangemodal'],
        render: () => (
            <ResidenceChangeDrawer
                visible
                onClose={noop}
                userId="demo-user"
                declared="ES"
                approved={null}
                onSaved={asyncNoop}
            />
        ),
    },
    '45-d-residence-support-note': {
        ...SURFACE_META['45-d-residence-support-note'],
        render: () => (
            <ResidenceChangeDrawer
                visible
                onClose={noop}
                userId="demo-user"
                declared="ES"
                approved="ES"
                onSaved={asyncNoop}
            />
        ),
    },
    '48-c-balancewarningmodal': {
        ...SURFACE_META['48-c-balancewarningmodal'],
        render: () => <BalanceWarningDrawer visible onCloseAction={noop} />,
    },
    '50-d-transactiondetailsdrawer': {
        ...SURFACE_META['50-d-transactiondetailsdrawer'],
        render: () => (
            <TransactionDetailsDrawer
                isOpen
                onClose={noop}
                transaction={
                    {
                        id: 'demo-tx',
                        direction: 'OUTGOING',
                        userName: 'ana',
                        fullName: 'Ana Ruiz',
                        amount: 25,
                        initials: 'AR',
                        status: 'completed',
                        date: '2026-08-01T10:00:00.000Z',
                        memo: 'Dinner',
                    } as never
                }
                transactionAmount="$25.00"
            />
        ),
    },
    '51-d-homeactiondrawers': {
        ...SURFACE_META['51-d-homeactiondrawers'],
    },
    '52-d-contributorsdrawer': {
        ...SURFACE_META['52-d-contributorsdrawer'],
        render: () => (
            <ContributorsDrawer
                contributors={[
                    {
                        uuid: 'c1',
                        username: 'ana',
                        person: personFrom({ username: 'ana', avatarKey: 'basic.star' }),
                        amount: '25.00',
                        createdAt: '2026-08-01T10:00:00.000Z',
                    },
                    // no pick — the username letter beside someone who has one
                    {
                        uuid: 'c2',
                        username: 'bruno',
                        person: personFrom({ username: 'bruno' }),
                        amount: '10.00',
                        createdAt: '2026-08-01T11:00:00.000Z',
                    },
                ]}
            />
        ),
    },
    '53-d-cancelsendlinkdrawer': {
        ...SURFACE_META['53-d-cancelsendlinkdrawer'],
        render: () => (
            <CancelSendLinkDrawer showCancelLinkDrawer setShowCancelLinkDrawer={noop} amount="$25.00" onClick={noop} />
        ),
    },
    '54-d-qrbottomdrawer': {
        ...SURFACE_META['54-d-qrbottomdrawer'],
        modalsContextFlag: 'qrScanner',
    },
    // the scanner's own drawer peeks under the camera; standalone and expanded, the share button the referral pr wired shows
    '54-e-qrbottomdrawer-share': {
        ...SURFACE_META['54-e-qrbottomdrawer-share'],
        render: () => (
            <QRBottomDrawer
                url="https://peanut.me/pay/demo"
                title="QR code"
                text="Let others scan this to pay you"
                buttonText="Share profile"
                source={REFERRAL_SOURCES.SCANNER_MY_QR}
                initiallyExpanded
            />
        ),
    },
    '55-d-supportdrawer': {
        ...SURFACE_META['55-d-supportdrawer'],
        modalsContextFlag: 'support',
    },
    '56-d-camerapermissionmodal': {
        ...SURFACE_META['56-d-camerapermissionmodal'],
        render: () => <CameraPermissionDrawer visible onRetry={noop} onClose={noop} onUploadImage={noop} />,
    },
    '57-d-raincooldownintromodal': {
        ...SURFACE_META['57-d-raincooldownintromodal'],
    },
    '58-d-stalecardapprovalreenablemodal': {
        ...SURFACE_META['58-d-stalecardapprovalreenablemodal'],
    },
    '59-d-successviewdetailscard': {
        ...SURFACE_META['59-d-successviewdetailscard'],
        render: () => (
            <div className="p-4">
                <SuccessViewDetailsCard title="Sent to @ana" amountDisplay="25.00" description="Arrives in minutes" />
            </div>
        ),
    },
    '60-d-offlinescreen': {
        ...SURFACE_META['60-d-offlinescreen'],
        render: () => <OfflineScreen />,
    },
    '61-d-backenderrorscreen': {
        ...SURFACE_META['61-d-backenderrorscreen'],
        render: () => <BackendErrorScreen reason="fetch_error" />,
    },
    '61-d-backenderrorscreen-slow': {
        ...SURFACE_META['61-d-backenderrorscreen-slow'],
        render: () => <BackendErrorScreen reason="timeout" />,
    },
    '62-d-unsupportedwebviewscreen': {
        ...SURFACE_META['62-d-unsupportedwebviewscreen'],
        render: () => <UnsupportedWebViewScreen />,
    },
    '63-d-emptystate': {
        ...SURFACE_META['63-d-emptystate'],
        render: () => (
            <div className="p-4">
                <EmptyState icon="search" title="Nothing here yet" description="Payments you make will show up here." />
            </div>
        ),
    },
    '64-d-nodataemptystate': {
        ...SURFACE_META['64-d-nodataemptystate'],
        render: () => (
            <div className="p-4">
                <NoDataEmptyState message="No transactions yet" />
            </div>
        ),
    },
    '65-d-faqs': {
        ...SURFACE_META['65-d-faqs'],
        render: () => (
            <div className="p-4">
                <FAQsPanel
                    heading="FAQ."
                    questions={[
                        { id: 'q1', question: 'How long does a transfer take?', answer: 'Usually a few minutes.' },
                        { id: 'q2', question: 'What does it cost?', answer: 'No fee on Peanut to Peanut.' },
                    ]}
                />
            </div>
        ),
    },
    '66-e-avatarpicker': {
        ...SURFACE_META['66-e-avatarpicker'],
        render: () => (
            <div className="p-4">
                <AvatarPicker open onOpenChange={noop} />
            </div>
        ),
    },
    '67-e-provideemailstep': {
        ...SURFACE_META['67-e-provideemailstep'],
        render: () => (
            <div className="p-4">
                <ProvideEmailStep visible onComplete={noop} onSkip={noop} />
            </div>
        ),
    },
    '68-e-bridgetosstep': {
        ...SURFACE_META['68-e-bridgetosstep'],
        render: () => (
            <div className="p-4">
                <BridgeTosStep visible onComplete={noop} onSkip={noop} />
            </div>
        ),
    },
    '71-e-kycprepchecklist-hosted': {
        ...SURFACE_META['71-e-kycprepchecklist-hosted'],
        render: () => (
            <div className="p-4">
                <KycPrepChecklist />
            </div>
        ),
    },
    '72-e-kycfailedcontent-terminal': {
        ...SURFACE_META['72-e-kycfailedcontent-terminal'],
        render: () => <KycFailedModal visible onClose={noop} onRetry={noop} isTerminal />,
    },
    '73-e-rejectlabelslist': {
        ...SURFACE_META['73-e-rejectlabelslist'],
        render: () => (
            <div className="p-4">
                <RejectLabelsList rejectLabels={['DOCUMENT_DAMAGED', 'UNSATISFACTORY_PHOTOS']} />
            </div>
        ),
    },
    '74-e-kycactionrequired': {
        ...SURFACE_META['74-e-kycactionrequired'],
        render: () => (
            <div className="p-4">
                <KycActionRequired onResume={noop} rejectLabels={['UNSATISFACTORY_PHOTOS']} />
            </div>
        ),
    },
    '75-e-rateunavailable': {
        ...SURFACE_META['75-e-rateunavailable'],
        render: () => (
            <div className="p-4">
                <RateUnavailable onRetry={noop} />
            </div>
        ),
    },
    '76-e-limitswarningcard-warning': {
        ...SURFACE_META['76-e-limitswarningcard-warning'],
        render: () => (
            <div className="p-4">
                <LimitsWarningCard
                    type="attention"
                    titleKind="attention"
                    title="Transaction limit"
                    items={[{ text: 'You can pay up to $500 today.' }]}
                />
            </div>
        ),
    },
    '77-e-limitswarningcard-error': {
        ...SURFACE_META['77-e-limitswarningcard-error'],
        render: () => (
            <div className="p-4">
                <LimitsWarningCard
                    type="error"
                    titleKind="blocking"
                    title="Transaction limit"
                    items={[{ text: 'You can pay up to $500 today.' }]}
                />
            </div>
        ),
    },
    '78-f-choice-guest-claim': {
        ...SURFACE_META['78-f-choice-guest-claim'],
        render: () => (
            <div className="flex min-h-dvh w-full flex-col justify-center gap-4 p-4">
                <SendLinkActionList
                    claimLinkData={
                        {
                            pubKey: 'demo-pubkey',
                            depositIdx: 0,
                            chainId: '42161',
                            contractVersion: 'v4.3',
                            status: 'CREATED',
                            createdAt: '2026-09-01T12:00:00.000Z',
                            senderAddress: '0x1111111111111111111111111111111111111111',
                            amount: BigInt(25_000_000),
                            tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
                            tokenDecimals: 6,
                            tokenSymbol: 'USDC',
                            sender: {
                                userId: 'demo-ana',
                                username: 'ana',
                                fullName: 'Ana Ruiz',
                                bridgeKycStatus: 'approved',
                                accounts: [],
                            },
                            link: 'https://peanut.me/claim?c=42161&v=v4.3&i=0#p=demo',
                            password: 'demo',
                        } as never
                    }
                    isLoggedIn={false}
                />
            </div>
        ),
    },
    '79-f-choice-direct-send': {
        ...SURFACE_META['79-f-choice-direct-send'],
        render: () => (
            <div className="flex min-h-dvh w-full flex-col justify-center p-4">
                <GuestPaymentMethodActionList isAmountEntered />
            </div>
        ),
    },
    '80-f-choice-semantic-request': {
        ...SURFACE_META['80-f-choice-semantic-request'],
        render: () => (
            <div className="flex min-h-dvh w-full flex-col justify-center p-4">
                <GuestPaymentMethodActionList isAmountEntered onPayWithExternalWallet={noop} />
            </div>
        ),
    },
    '81-f-choice-request-pot': {
        ...SURFACE_META['81-f-choice-request-pot'],
        render: () => (
            <div className="flex min-h-dvh w-full flex-col justify-center p-4">
                <RequestPotActionList
                    isAmountEntered
                    usdAmount="25"
                    recipientUserId="demo-ana"
                    person={personFrom({ username: 'ana' })}
                    balance={{ hasSufficientBalance: true, isInsufficientBalance: false, isBalancePending: false }}
                    addMoney={{ gapUsd: undefined, openAddMoney: noop }}
                    onPayWithPeanut={noop}
                    onPayWithExternalWallet={noop}
                />
            </div>
        ),
    },
    '81-g-request-pot-partial': {
        ...SURFACE_META['81-g-request-pot-partial'],
        render: () => <RequestPotPartialSurface />,
    },
    '82-e-card-creating': {
        ...SURFACE_META['82-e-card-creating'],
        render: () => (
            <AppPageSurface>
                <ApplicationStatusScreen variant="creating-card" />
            </AppPageSurface>
        ),
    },
    '82-f-choice-card-requires-info': {
        ...SURFACE_META['82-f-choice-card-requires-info'],
        render: () => (
            <AppPageSurface>
                <ApplicationStatusScreen
                    variant="requires-info"
                    onUploadProofOfAddress={noop}
                    onUploadIdentity={noop}
                    onContactSupport={noop}
                />
            </AppPageSurface>
        ),
    },
    '82-f-choice-card-needs-review': {
        ...SURFACE_META['82-f-choice-card-needs-review'],
        render: () => (
            <AppPageSurface>
                <ApplicationStatusScreen
                    variant="requires-info"
                    reasonCode="card_needs_review"
                    onUploadProofOfAddress={noop}
                    onUploadIdentity={noop}
                    onContactSupport={noop}
                />
            </AppPageSurface>
        ),
    },
    '82-g-card-tax-id': {
        ...SURFACE_META['82-g-card-tax-id'],
        render: () => <CardInformationSurface actions={['provideTaxId']} />,
    },
    '82-h-card-birth-date': {
        ...SURFACE_META['82-h-card-birth-date'],
        render: () => <CardInformationSurface actions={['provideBirthDate']} />,
    },
    '82-i-card-information-both': {
        ...SURFACE_META['82-i-card-information-both'],
        render: () => <CardInformationSurface actions={['provideTaxId', 'provideBirthDate']} />,
    },
    '82-j-card-information-error': {
        ...SURFACE_META['82-j-card-information-error'],
        render: () => <CardInformationSurface actions={['provideTaxId']} failed />,
    },
    '92-f-withdraw-amount-error': {
        ...SURFACE_META['92-f-withdraw-amount-error'],
        render: () => <WithdrawAmountErrorSurface />,
    },
    '83-f-choice-residence-restricted': {
        ...SURFACE_META['83-f-choice-residence-restricted'],
        render: () => <SetupScreen screenId="payment-plan" residenceCountry="RU" />,
    },
    '84-f-choice-public-profile-guest': {
        ...SURFACE_META['84-f-choice-public-profile-guest'],
        render: () => (
            <AppPageSurface>
                <PublicProfile username="alice" isLoggedIn={false} onSendClick={noop} />
            </AppPageSurface>
        ),
    },
    '85-f-choice-claim-error': {
        ...SURFACE_META['85-f-choice-claim-error'],
        render: () => (
            <div className="flex min-h-dvh w-full flex-col justify-center p-4">
                <ClaimErrorView
                    title="We couldn't complete the claim"
                    message="The transfer is still safe. Try again or ask support for help."
                    primaryButtonText="Try again"
                    onPrimaryClick={noop}
                />
            </div>
        ),
    },
    '86-f-choice-not-found': {
        ...SURFACE_META['86-f-choice-not-found'],
        render: () => <NotFoundScreen />,
    },
    '87-f-request-created': {
        ...SURFACE_META['87-f-request-created'],
        render: () => (
            <AppPageSurface>
                <RequestCreatedView
                    requestId="fixture-request"
                    generatedLink="https://peanut.me/request/pay?id=fixture-request"
                    requestAmount="25"
                    currency="EUR"
                    bankPayable={false}
                    onDone={noop}
                    doneGoesHome
                />
            </AppPageSurface>
        ),
    },
    '88-f-request-bank-currency': {
        ...SURFACE_META['88-f-request-bank-currency'],
        render: () => (
            <div className="flex min-h-dvh w-full flex-col justify-center p-4">
                <BankTransferChooserDrawer
                    requestId="fixture-request"
                    rails={[
                        {
                            kind: 'bank',
                            railId: 'bridge.sepa_eu',
                            reference: 'PEANUT-1234',
                            payerAmount: { amount: '25.00', currency: 'EUR', isEstimate: false },
                        },
                        {
                            kind: 'bank',
                            railId: 'bridge.faster_payments_gb',
                            reference: 'PEANUT-1234',
                            payerAmount: { amount: '21.50', currency: 'GBP', isEstimate: true },
                        },
                    ]}
                    person={personFrom({ username: 'ana', avatarKey: 'basic.frog' })}
                    requestMessage="Dinner in Berlin"
                    requestAmount="25.00 EUR"
                    bankRowProps={{ bankPayable: true, remainingUsd: 27 }}
                    onUnavailable={noop}
                />
            </div>
        ),
    },
    '89-f-withdraw-review-insufficient': {
        ...SURFACE_META['89-f-withdraw-review-insufficient'],
        render: () => <WithdrawReviewSurface />,
    },
    '90-f-withdraw-review-processing': {
        ...SURFACE_META['90-f-withdraw-review-processing'],
        render: () => <WithdrawReviewSurface isProcessing />,
    },
    '92-f-deposit-account-closed': {
        ...SURFACE_META['92-f-deposit-account-closed'],
        render: () => <MantecaAccountUnavailableSurface action="deposit" />,
    },
    '93-f-withdraw-account-closed': {
        ...SURFACE_META['93-f-withdraw-account-closed'],
        render: () => <MantecaAccountUnavailableSurface action="withdraw" />,
    },
    '94-f-pix-deposit': {
        ...SURFACE_META['94-f-pix-deposit'],
        render: () => <PixDepositSurface />,
    },
    '94-g-pix-withdraw-on-its-way': {
        ...SURFACE_META['94-g-pix-withdraw-on-its-way'],
        render: () => <PixWithdrawOutcomeSurface />,
    },
    '94-h-pix-withdraw-arrived-to': {
        ...SURFACE_META['94-h-pix-withdraw-arrived-to'],
        render: () => <PixWithdrawOutcomeSurface />,
    },
    '94-i-pix-withdraw-arrived-unnamed': {
        ...SURFACE_META['94-i-pix-withdraw-arrived-unnamed'],
        render: () => <PixWithdrawOutcomeSurface unnamed />,
    },
    '94-j-pix-review-quote-moved': {
        ...SURFACE_META['94-j-pix-review-quote-moved'],
        render: () => <PixWithdrawFormSurface variant="quote-moved" />,
    },
    '94-k-pix-review-after-init': {
        ...SURFACE_META['94-k-pix-review-after-init'],
        render: () => <PixWithdrawFormSurface variant="after-init" />,
    },
    // the shot fixture's entry ended CANCELLED after this session funded it: support, never "on its way"
    '94-l-pix-withdraw-stuck': {
        ...SURFACE_META['94-l-pix-withdraw-stuck'],
        render: () => <PixWithdrawOutcomeSurface />,
    },
    '94-m-pix-withdraw-past-arrival': {
        ...SURFACE_META['94-m-pix-withdraw-past-arrival'],
        render: () => <PixWithdrawOutcomeSurface pastArrival />,
    },
    '94-n-pix-withdraw-past-arrival-unnamed': {
        ...SURFACE_META['94-n-pix-withdraw-past-arrival-unnamed'],
        render: () => <PixWithdrawOutcomeSurface unnamed pastArrival />,
    },
    // release 172: the Manteca QR pay pending screen after the API's completion wait ends PROCESSING
    '94-o-qr-pay-pending': {
        ...SURFACE_META['94-o-qr-pay-pending'],
        render: () => (
            <AppPageSurface>
                <QRPaymentStatusView status="processing" payment={QR_PAY_SURFACE_PAYMENT} onViewActivity={noop} />
            </AppPageSurface>
        ),
    },
    '94-p-qr-pay-refunded': {
        ...SURFACE_META['94-p-qr-pay-refunded'],
        render: () => (
            <AppPageSurface>
                <QRPaymentStatusView status="refunded" payment={QR_PAY_SURFACE_PAYMENT} onViewActivity={noop} />
            </AppPageSurface>
        ),
    },
    '94-q-qr-pay-failed': {
        ...SURFACE_META['94-q-qr-pay-failed'],
        render: () => (
            <AppPageSurface>
                <QRPaymentStatusView status="failed" payment={QR_PAY_SURFACE_PAYMENT} onViewActivity={noop} />
            </AppPageSurface>
        ),
    },
    '82-k-card-hold-support': {
        ...SURFACE_META['82-k-card-hold-support'],
        render: () => (
            <AppPageSurface>
                <ApplicationStatusScreen
                    variant="setup-hold"
                    holdReason="sent-back"
                    onContactSupport={noop}
                    onPrev={noop}
                />
            </AppPageSurface>
        ),
    },
    '82-l-card-hold-review': {
        ...SURFACE_META['82-l-card-hold-review'],
        render: () => (
            <AppPageSurface>
                <ApplicationStatusScreen
                    variant="setup-hold"
                    holdReason="in-review"
                    onContactSupport={noop}
                    onPrev={noop}
                />
            </AppPageSurface>
        ),
    },
    '82-m-card-hold-id-check': {
        ...SURFACE_META['82-m-card-hold-id-check'],
        render: () => (
            <AppPageSurface>
                <ApplicationStatusScreen
                    variant="setup-hold"
                    holdReason="identity-restart"
                    idCheck={{ gate: 'start', open: noop }}
                    onContactSupport={noop}
                    onPrev={noop}
                />
            </AppPageSurface>
        ),
    },
    '82-n-card-hosted-still-pending': {
        ...SURFACE_META['82-n-card-hosted-still-pending'],
        render: () => (
            <AppPageSurface>
                <ApplicationStatusScreen
                    variant="requires-info"
                    reasonCode="proof_of_address"
                    rainHosted={{ kind: 'proofOfAddress', onStart: noop, stillPendingAfterReturn: true }}
                    onContactSupport={noop}
                    onPrev={noop}
                />
            </AppPageSurface>
        ),
    },
    '82-o-card-hosted-settling': {
        ...SURFACE_META['82-o-card-hosted-settling'],
        render: () => (
            <AppPageSurface>
                <ApplicationStatusScreen
                    variant="requires-info"
                    reasonCode="proof_of_address"
                    rainHosted={{ kind: 'proofOfAddress', onStart: noop, isSettling: true }}
                    onContactSupport={noop}
                    onPrev={noop}
                />
            </AppPageSurface>
        ),
    },
    'ars-setup-wait-add-money': {
        ...SURFACE_META['ars-setup-wait-add-money'],
        render: () => (
            <AppPageSurface>
                <ArsSetupWaitScreen loader={null} takingLong addingMoney onBack={noop} />
            </AppPageSurface>
        ),
    },
    'ars-setup-wait-withdraw': {
        ...SURFACE_META['ars-setup-wait-withdraw'],
        render: () => (
            <AppPageSurface>
                <ArsSetupWaitScreen loader={null} takingLong addingMoney={false} onBack={noop} />
            </AppPageSurface>
        ),
    },
    '70-d-activationctas-outbound': {
        // the first-payment chooser opens on the row tap — the shot spec (or a
        // human) clicks the row; needs a fixture granting card access
        ...SURFACE_META['70-d-activationctas-outbound'],
        render: () => <ActivationCTAs onboarding={FUNDED_CARD_ONBOARDING} />,
    },
    '66-d-backupfaqlosephone': {
        ...SURFACE_META['66-d-backupfaqlosephone'],
        render: () => <BackupFaqDrawers active="lose-phone" onClose={noop} platform="ios" />,
    },
    '67-d-backupfaqchangephone': {
        ...SURFACE_META['67-d-backupfaqchangephone'],
        render: () => <BackupFaqDrawers active="change-phone" onClose={noop} platform="ios" />,
    },
    '68-d-backupfaqexportkeys': {
        ...SURFACE_META['68-d-backupfaqexportkeys'],
        render: () => <BackupFaqDrawers active="export-keys" onClose={noop} platform="ios" />,
    },
    // The redesigned sign-up (TASK-25016), one surface per step and seed. Fixtures `setup-redesign-<screen>--<state>`
    // open these with the API answers for each contract state; the visual gate drives the rest.
    'setup-redesign-landing': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-landing'],
        render: () => <RedesignStepSurface screenId="landing" />,
    },
    'setup-redesign-username': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-username'],
        render: () => <RedesignStepSurface screenId="signup" />,
    },
    'setup-redesign-username-return': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-username-return'],
        render: () => <RedesignStepSurface screenId="signup" seed={{ username: 'luckyotter' }} />,
    },
    'setup-redesign-passkey': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-passkey'],
        render: () => (
            <RedesignStepSurface
                screenId="passkey"
                seed={{
                    username: 'luckyotter',
                    residenceCountry: 'AR',
                    nationalityCountry: 'AR',
                    fundingChannel: 'bank',
                    paymentChannel: 'qr',
                }}
            />
        ),
    },
    'setup-redesign-passkey-second-cancel': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-passkey-second-cancel'],
        render: () => (
            <SetupScreen screenId="passkey" username="luckyotter">
                <PasskeyScreenView passkey={previewPasskey('android-cancel')} />
            </SetupScreen>
        ),
    },
    'setup-redesign-passkey-took-too-long': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-passkey-took-too-long'],
        render: () => (
            <SetupScreen screenId="passkey" username="luckyotter">
                <PasskeyScreenView passkey={previewPasskey('took-too-long')} />
            </SetupScreen>
        ),
    },
    'setup-redesign-passkey-left-app': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-passkey-left-app'],
        render: () => (
            <SetupScreen screenId="passkey" username="luckyotter">
                <PasskeyScreenView passkey={previewPasskey('left-app')} />
            </SetupScreen>
        ),
    },
    'setup-redesign-passkey-check-screen-lock': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-passkey-check-screen-lock'],
        render: () => (
            <SetupScreen screenId="passkey" username="luckyotter">
                <PasskeyScreenView passkey={previewPasskey('screen-lock')} />
            </SetupScreen>
        ),
    },
    'setup-redesign-passkey-check-no-provider': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-passkey-check-no-provider'],
        render: () => (
            <SetupScreen screenId="passkey" username="luckyotter">
                <PasskeyScreenView passkey={previewPasskey('no-provider')} />
            </SetupScreen>
        ),
    },
    'setup-redesign-passkey-failed-android': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-passkey-failed-android'],
        render: () => (
            <SetupScreen screenId="passkey" username="luckyotter">
                <PasskeyScreenView passkey={previewPasskey('android-setup')} />
            </SetupScreen>
        ),
    },
    'setup-redesign-passkey-cannot-create-other': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-passkey-cannot-create-other'],
        render: () => (
            <SetupScreen screenId="passkey" username="luckyotter">
                <PasskeyScreenView passkey={previewPasskey(null, { isProviderUnsupportedOpen: true })} />
            </SetupScreen>
        ),
    },
    'setup-redesign-passkey-login-recovery': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-passkey-login-recovery'],
        render: () => {
            const base = previewPasskey(null)
            return (
                <SetupScreen screenId="passkey" username="luckyotter">
                    <PasskeyScreenView
                        passkey={{
                            ...base,
                            usernameTaken: true,
                            recoveryDrawer: { ...base.recoveryDrawer, visible: true },
                        }}
                    />
                </SetupScreen>
            )
        },
    },
    'setup-redesign-invite': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-invite'],
        render: () => <RedesignStepSurface screenId="invite" seed={{ username: 'luckyotter' }} />,
    },
    'setup-redesign-invite-found': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-invite-found'],
        render: () => (
            <RedesignStepSurface screenId="invite" seed={{ username: 'luckyotter', inviteSelection: 'fulano' }} />
        ),
    },
    'setup-redesign-invite-invited': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-invite-invited'],
        render: () => (
            <RedesignStepSurface
                screenId="invite"
                seed={{ username: 'luckyotter', residenceCountry: 'AR', inviteLink: 'fulano' }}
            />
        ),
    },
    'setup-redesign-invite-acquisition': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-invite-acquisition'],
        render: () => (
            <RedesignStepSurface
                screenId="invite"
                seed={{ username: 'luckyotter', residenceCountry: 'AR', acquisitionLink: 'fulano' }}
            />
        ),
    },
    'setup-redesign-accounts': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-accounts'],
        render: () => <RedesignStepSurface screenId="advantage-fees" />,
    },
    'setup-redesign-card': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-card'],
        render: () => <RedesignStepSurface screenId="advantage-card" />,
    },
    'setup-redesign-residence': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-residence'],
        render: () => <RedesignStepSurface screenId="residence" seed={{ residenceCountry: 'AR' }} />,
    },
    'setup-redesign-residence-empty': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-residence-empty'],
        render: () => <RedesignStepSurface screenId="residence" />,
    },
    'setup-redesign-residence-differ': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-residence-differ'],
        render: () => (
            <RedesignStepSurface screenId="residence" seed={{ residenceCountry: 'PT', nationalityCountry: 'BR' }} />
        ),
    },
    'setup-redesign-residence-refused': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-residence-refused'],
        render: () => (
            <RedesignStepSurface screenId="residence" seed={{ residenceCountry: 'AR', nationalityCountry: 'CU' }} />
        ),
    },
    'setup-redesign-plan': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-plan'],
        render: () => <RedesignStepSurface screenId="payment-plan" seed={{ residenceCountry: 'AR' }} />,
    },
    'setup-redesign-plan-filled': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-plan-filled'],
        render: () => (
            <RedesignStepSurface
                screenId="payment-plan"
                seed={{ residenceCountry: 'AR', fundingChannel: 'bank', paymentChannel: 'qr' }}
            />
        ),
    },
    'setup-redesign-plan-single': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-plan-single'],
        render: () => <RedesignStepSurface screenId="payment-plan" seed={{ residenceCountry: 'PT' }} />,
    },
    'setup-redesign-plan-us': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-plan-us'],
        render: () => <RedesignStepSurface screenId="payment-plan" seed={{ residenceCountry: 'US' }} />,
    },
    'setup-redesign-plan-pt': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-plan-pt'],
        render: () => <RedesignStepSurface screenId="payment-plan" seed={{ residenceCountry: 'PT' }} />,
    },
    'setup-redesign-email': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-email'],
        render: () => <RedesignStepSurface screenId="notification-email" seed={{ username: 'luckyotter' }} />,
    },
    'setup-redesign-email-filled': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-email-filled'],
        render: () => (
            <RedesignStepSurface
                screenId="notification-email"
                seed={{ username: 'luckyotter', notificationEmail: 'luckyotter@gmail.com' }}
            />
        ),
    },
    'setup-redesign-email-typo': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-email-typo'],
        render: () => (
            <RedesignStepSurface
                screenId="notification-email"
                seed={{ username: 'luckyotter', notificationEmail: 'maria@gmial.com' }}
            />
        ),
    },
    'setup-redesign-notifications': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-notifications'],
        render: () => <RedesignStepSurface screenId="notification-permission" />,
    },
    'setup-redesign-final': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-final'],
        render: () => <RedesignStepSurface screenId="advantage-control" seed={{ username: 'luckyotter' }} />,
    },
    'setup-redesign-final-finish': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-final-finish'],
        render: () => <RedesignStepSurface screenId="advantage-control" finishRoute />,
    },
    'setup-redesign-celebration': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-celebration'],
        render: () => (
            <RedesignStepSurface
                screenId="advantage-control"
                seed={{ username: 'luckyotter', signupCompleted: true }}
            />
        ),
    },
    'setup-redesign-celebration-claim': {
        ...SETUP_REDESIGN_SURFACES['setup-redesign-celebration-claim'],
        render: () => (
            <RedesignStepSurface
                screenId="advantage-control"
                seed={{ username: 'luckyotter', signupCompleted: true, signupEntryFlow: 'claim' }}
            />
        ),
    },
}

/** The open reworks, one render per option, so a choice can be made by eye. */
export const OPTION_SURFACES: Record<string, { name: string; render: () => React.ReactNode }> = {
    'opt-passkey-a': { name: 'PasskeySetupHelpDrawer — A', render: () => <PasskeyHelpA /> },
    'opt-passkey-b': { name: 'PasskeySetupHelpDrawer — B', render: () => <PasskeyHelpB /> },
    'opt-passkey-c': { name: 'PasskeySetupHelpDrawer — C', render: () => <PasskeyHelpC /> },
    'opt-passkey-d': { name: 'PasskeySetupHelpDrawer — D', render: () => <PasskeyHelpD /> },
}

export { SURFACE_IDS } from './list'
