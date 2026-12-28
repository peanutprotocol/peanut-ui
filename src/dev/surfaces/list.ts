/**
 * The surface list, as plain data. Kept free of component imports so the
 * Playwright shot spec (e2e/shots/surfaces.spec.ts) can require it under Node —
 * the same rule src/dev/fixtures/registry.ts follows.
 *
 * `blocked` marks a surface that opens itself from live state and has no prop
 * to force; the gallery prints the reason instead of a staged mock.
 */

import { DOWNLOAD_PROMPT_FIXTURE } from '../fixtures/active'
import { OPEN_DIALOG, HOME_ADD_DRAWER_CHECKPOINT } from '../fixtures/types'
import { API_CONTRACT_STATES } from './api-contract-states'

export type SurfaceMeta = {
    name: string
    path: string
    /** Human-readable state inputs used by this deterministic capture. */
    captureState?: string[]
    /** A visible element owned by the mounted component, not just the gallery shell. */
    expectSelector?: string
    blocked?: string
    /** Capture on the app route when its own providers open the surface. */
    captureRoute?: { route?: string; fixture: string; event?: 'rain:cooldown' | 'rain:stale-card-approval' }
    camera?: 'synthetic' | 'denied'
    sessionStorage?: Record<string, string>
    expectsLoading?: boolean
    /** Fixture the shot spec must load instead of its default — for surfaces
     *  whose open state depends on an API answer the demo baseline lacks. */
    shotFixture?: string
    /** Accessible name of a button the shot spec clicks after load — for
     *  surfaces that mount closed and open on an in-surface action. The spec
     *  asserts a dialog is open before capturing. */
    shotClick?: string
    /** Stable test id for a translated trigger that opens a dialog. The capture
     *  runner proves that the dialog opened before it records the surface. */
    shotClickTestId?: string
}

const apiRibbon = (id: string): SurfaceMeta => {
    const state = API_CONTRACT_STATES[id]
    return {
        name: state.name,
        path: 'Global/TestBuildRibbon.tsx',
        captureState: [`API status: ${state.api.status}`, `route contract fault: ${state.api.contractError}`],
        expectSelector: '[data-testid="test-build-ribbon"]',
    }
}

export const SURFACE_META: Record<string, SurfaceMeta> = {
    'deposit-card-state-blocked': {
        name: 'Closed card row drawer — unavailable in this US state',
        path: 'features/deposit-accounts/components/ClosedRowDrawer.tsx',
        shotFixture: 'profile-accounts-card-state-blocked',
        captureState: ['closed=card-restricted', 'reason=geo-blocked', 'residence=US', 'state=NY'],
        expectSelector: '[role="dialog"][data-state="open"][data-testid="closed-row-drawer"]',
    },
    'deposit-residence-door': {
        name: 'Closed Pix row drawer — the residence door for a user with an approved residence',
        path: 'features/deposit-accounts/components/ClosedRowDrawer.tsx',
        shotFixture: 'profile-accounts-residence-door',
        captureState: ['closed=residence', 'corridor=PIX_BR', 'residence=PT (approved)'],
        expectSelector: '[role="dialog"][data-state="open"][data-testid="closed-row-drawer"]',
    },
    'deposit-pix-route-residence': {
        name: 'Closed Pix row drawer — deposits unavailable outside Brazil',
        path: 'features/deposit-accounts/components/ClosedRowDrawer.tsx',
        shotFixture: 'profile-accounts-pix-route-residence',
        captureState: ['closed=pix-route', 'residence=DE', 'reason=residence_not_served'],
        expectSelector: '[role="dialog"][data-state="open"][data-testid="closed-row-drawer"]',
    },
    'deposit-account-limit-held': {
        name: 'Account limit drawer — the held accounts lead, each opening its details',
        path: 'features/deposit-accounts/components/ClosedRowDrawer.tsx',
        captureState: ['closed=account-limit', 'limit=2', 'held=SEPA_EU, ACH_US'],
        expectSelector: '[role="dialog"][data-state="open"][data-testid="closed-row-drawer"]',
    },
    'deposit-address-launch-loading': {
        expectsLoading: true,
        name: 'Bank address check — opening',
        path: 'features/deposit-accounts/components/AddressLaunchModal.tsx',
        captureState: ['visible=true', 'loading=true'],
        expectSelector: '[role="dialog"] [aria-busy="true"]',
    },
    'deposit-address-launch-error': {
        name: 'Bank address check — launch failed, retry available',
        path: 'features/deposit-accounts/components/AddressLaunchModal.tsx',
        captureState: ['visible=true', 'loading=false', 'error=gate.actFailed'],
        expectSelector: '[role="dialog"] [role="alert"]',
    },
    'deposit-address-submitted-toast': {
        name: 'Bank address check — submitted toast',
        path: 'features/deposit-accounts/useDepositGateRemediation.tsx',
        captureState: ['address step submitted'],
        expectSelector: '[role="status"]',
    },
    'card-address-launch-loading': {
        expectsLoading: true,
        name: 'Card address check — opening',
        path: 'features/card/components/CardResidenceAddressScreen.tsx',
        captureState: ['state=required', 'loading=true'],
        expectSelector: 'button [role="status"]',
    },
    'card-address-launch-error': {
        name: 'Card address check — launch failed, retry available',
        path: 'features/card/components/CardResidenceAddressScreen.tsx',
        captureState: ['state=required', 'loading=false', 'error=errorStartActionFailed'],
        expectSelector: '[role="alert"]',
    },
    'card-address-unavailable': {
        name: 'Card address check — status unavailable, retry available',
        path: 'features/card/components/CardResidenceAddressScreen.tsx',
        captureState: ['state=unavailable'],
        expectSelector: 'h1',
    },
    'standalone-error-card': {
        name: 'Card — load failed',
        path: 'features/card/CardPage.tsx',
        expectSelector: '[data-testid="standalone-error-card"] h1',
    },
    'standalone-error-card-recovery': {
        name: 'Card recovery — unavailable',
        path: 'features/card-recovery/CardRecoveryPage.tsx',
        expectSelector: '[data-testid="standalone-error-card-recovery"] h1',
    },
    'standalone-error-claim': {
        name: 'Claim — payment failed',
        path: 'Claim/Link/Onchain/Success.view.tsx',
        expectSelector: '[data-testid="standalone-error-claim"] h1',
    },
    'standalone-error-send': {
        name: 'Send — bank payment failed',
        path: 'features/withdraw/views/MantecaBankWithdrawFlow.tsx',
        expectSelector: '[data-testid="standalone-error-send"] h1',
    },
    'standalone-error-withdraw': {
        name: 'Withdraw — bank withdrawal failed',
        path: 'features/withdraw/views/MantecaBankWithdrawFlow.tsx',
        expectSelector: '[data-testid="standalone-error-withdraw"] h1',
    },
    'standalone-error-wallet-recovery': {
        name: 'Recover wallet — unavailable',
        path: 'app/recover-wallet/page.tsx',
        expectSelector: '[data-testid="standalone-error-wallet-recovery"] h1',
    },
    ...Object.fromEntries(Object.keys(API_CONTRACT_STATES).map((id) => [id, apiRibbon(id)])),
    'numeric-request-amount-4000': {
        name: 'Request amount — 4,000 USDC (input only, no navigation)',
        path: 'Global/AmountInput/index.tsx',
        captureState: ['suggestedAmount=4000', 'realSlider=true'],
        expectSelector: 'input[value="4000"]',
    },
    'numeric-request-rate-unavailable': {
        name: 'Request amount — rate unavailable (input only, no navigation)',
        path: 'Global/AmountInput/index.tsx',
        captureState: ['initialAmount=4000', 'secondaryRate=unavailable'],
        expectSelector: 'button[disabled]',
    },
    'numeric-request-amount-invalid': {
        name: 'Request amount — invalid input cleared (input only, no navigation)',
        path: 'Global/AmountInput/index.tsx',
        captureState: ['initialAmount=invalid', 'realSlider=true'],
        expectSelector: 'input[value=""]',
    },
    '01-a-landing': { name: 'Landing', path: 'Setup/redesign/Landing/LandingScreen.tsx' },
    '03-c-residence-congrats': {
        name: 'Payment plan',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
        shotFixture: 'setup-payment-plan',
    },
    '03-h-funding-methods': {
        name: 'Setup — funding methods',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
        shotClickTestId: 'setup-funding-channel',
        expectSelector: '[role="dialog"]:not([aria-modal="false"])',
        shotFixture: 'setup-payment-plan',
    },
    '03-i-payment-methods': {
        name: 'Setup — payment methods',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
        shotClickTestId: 'setup-payment-channel',
        expectSelector: '[role="dialog"]:not([aria-modal="false"])',
        shotFixture: 'setup-payment-plan',
    },
    '03-j-funding-methods-argentina': {
        name: 'Setup — funding methods, resident of Argentina',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
        shotClickTestId: 'setup-funding-channel',
        expectSelector: '[role="dialog"]:not([aria-modal="false"])',
        shotFixture: 'setup-payment-plan',
    },
    '03-k-funding-pix-chosen': {
        name: 'Setup — Pix chosen to add money, resident of Brazil',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
        shotFixture: 'setup-payment-plan',
    },
    '03-a-residence-select': { name: 'Residence — select', path: 'Setup/redesign/Residence/ResidenceScreen.tsx' },
    '03-b-residence-compare': {
        expectSelector: '[data-testid="setup-redesign-residence-column-BR"]',
        name: 'Residence — two countries compared',
        path: 'Setup/redesign/Residence/ResidenceCompareView.tsx',
        shotClickTestId: 'setup-residence-continue',
    },
    '05-a-signtesttransaction': {
        shotFixture: 'setup-redesign-final-finish-route',
        expectSelector: '[data-testid="setup-redesign-below"]',
        name: 'Final passkey confirmation',
        path: 'Setup/redesign/FinalConfirm/FinalConfirmScreen.tsx',
    },
    '05-b-signtesttransaction-network-busy': {
        blocked: 'This state needs a busy test-transaction response from the wallet provider',
        name: 'Final passkey confirmation — network busy, confirm later',
        path: 'Setup/redesign/FinalConfirm/FinalConfirmScreen.tsx',
    },
    '06-a-signup': { name: 'Signup', path: 'Setup/redesign/Username/UsernameScreen.tsx' },
    '06-c-passkey': {
        name: 'Create passkey',
        path: 'Setup/redesign/Passkey/PasskeyScreen.tsx',
        shotFixture: 'setup-passkey',
        captureState: ['username=kimchi', 'residence=PT', 'nationality=PT', 'funding=bank', 'payment=card'],
        expectSelector: '[data-testid="passkey-create"]',
    },
    '06-b-invite': { name: 'Invited by a friend', path: 'Setup/redesign/Invite/InviteScreen.tsx' },
    '02-b-advantage-card': { name: 'Setup benefit — card', path: 'Setup/redesign/Card/CardScreen.tsx' },
    '04-b-advantage-fees': { name: 'Setup benefit — accounts', path: 'Setup/redesign/Accounts/AccountsScreen.tsx' },
    '07-c-notification-email': { name: 'Setup — notification email', path: 'Setup/redesign/Email/EmailScreen.tsx' },
    '07-d-notification-settings': {
        name: 'Setup — notification settings',
        path: 'Setup/redesign/Notifications/NotificationsScreen.tsx',
    },
    '07-e-setup-celebration': {
        expectSelector: '[data-testid="setup-redesign-celebration"]',
        name: 'Setup — full-screen account celebration',
        path: 'Setup/redesign/Celebration/CelebrationScreen.tsx',
    },
    '07-f-setup-verify-start': {
        name: 'Verify start — the one verify intro (/verify, new user)',
        path: 'Setup/redesign/VerifyStart/VerifyStartScreen.tsx',
    },
    '07-b-advantage-control': {
        name: 'Setup benefit — control',
        path: 'Setup/redesign/FinalConfirm/FinalConfirmScreen.tsx',
    },
    '08-a-passkeysetuphelpmodal': {
        expectSelector: OPEN_DIALOG,
        name: 'PasskeySetupHelpDrawer',
        path: 'Setup/Views/PasskeySetupHelpDrawer.tsx',
    },
    '08-b-loginrecoverydrawer': {
        expectSelector: OPEN_DIALOG,
        name: 'LoginRecoveryDrawer',
        path: 'Setup/Views/LoginRecoveryDrawer.tsx',
        captureState: ['platform=ios', 'signup=offered'],
    },
    '08-c-loginrecoverydrawer-web': {
        expectSelector: OPEN_DIALOG,
        name: 'LoginRecoveryDrawer — web, no sign-up',
        path: 'Setup/Views/LoginRecoveryDrawer.tsx',
        captureState: ['platform=web', 'signup=omitted'],
    },
    '10-a-confirminvitemodal': {
        name: 'Confirm invite — Bank transfer',
        path: 'Global/ConfirmInviteModal/index.tsx',
        captureState: ['selectedMethod=Bank transfer'],
    },
    '11-a-earlyusermodal': {
        expectSelector: '[role="dialog"] [data-testid="early-user-content"]',
        captureRoute: { route: '/home', fixture: 'early-user' },
        name: 'EarlyUserDrawer',
        path: 'Global/EarlyUserDrawer/index.tsx',
        shotFixture: 'early-user',
    },
    '12-a-eastereggmodal': {
        expectSelector: OPEN_DIALOG,
        name: 'EasterEggDrawer',
        path: 'Global/EasterEggDrawer/index.tsx',
    },
    '13-a-guestloginmodal': { name: 'GuestLoginModal', path: 'Global/GuestLoginModal/index.tsx' },
    '14-a-guestverificationmodal': { name: 'GuestVerificationModal', path: 'Global/GuestVerificationModal/index.tsx' },
    '15-a-invitefriendsmodal': { name: 'InviteFriendsModal', path: 'Global/InviteFriendsModal/index.tsx' },
    '17-a-nomorejailmodal': {
        sessionStorage: { showNoMoreJailModal: 'true' },
        expectSelector: OPEN_DIALOG,
        name: 'NoMoreJailDrawer',
        path: 'Global/NoMoreJailDrawer/index.tsx',
    },
    '18-a-reconsentmodal': {
        expectSelector: '[data-testid="reconsent-documents"]',
        captureRoute: { route: '/home', fixture: 'reconsent' },
        name: 'ReConsentModal',
        path: 'Global/ReConsentModal/index.tsx',
        blocked: 'The account attention manager opens this prompt on Home when consent documents are outdated.',
    },
    '19-a-unsupportedbrowsermodal': {
        name: 'UnsupportedBrowserModal',
        path: 'Global/UnsupportedBrowserModal/index.tsx',
    },
    '20-a-setupnotificationsmodal': {
        name: 'SetupNotificationsModal',
        path: 'Notifications/SetupNotificationsModal.tsx',
    },
    '22-b-initiatekycmodal': { name: 'InitiateKycModal (default)', path: 'Kyc/InitiateKycModal.tsx' },
    '23-b-kycreverificationpendingmodal': {
        name: 'KycReverificationPendingModal',
        path: 'Kyc/KycReverificationPendingModal.tsx',
    },
    '24-b-kycverificationinprogressmodal': {
        expectsLoading: true,
        name: 'KycVerificationInProgressModal (verifying)',
        path: 'Kyc/KycVerificationInProgressModal.tsx',
    },
    '24-c-kyctaxidsubmitted': {
        name: 'KycVerificationInProgressModal (tax ID submitted)',
        path: 'Kyc/KycVerificationInProgressModal.tsx',
    },
    '24-c-kyc-ready-ars-action': {
        name: 'KYC complete — ARS needs one more step',
        path: 'Kyc/KycVerificationInProgressModal.tsx',
    },
    '24-d-kyc-ready-bank-review': {
        name: 'KYC complete — EUR under review',
        path: 'Kyc/KycVerificationInProgressModal.tsx',
    },
    '24-e-kyc-document-received': {
        name: 'KycVerificationInProgressModal (document received)',
        path: 'Kyc/KycVerificationInProgressModal.tsx',
    },
    '25-b-kycactionrequiredmodal': { name: 'KycActionRequiredModal', path: 'Kyc/modals/KycActionRequiredModal.tsx' },
    '26-b-kycfailedmodal': { name: 'KycFailedModal', path: 'Kyc/modals/KycFailedModal.tsx' },
    '27-b-kycprocessingmodal': { name: 'KycProcessingModal', path: 'Kyc/modals/KycProcessingModal.tsx' },
    '28-b-kycregionrestrictedmodal': {
        name: 'KycRegionRestrictedModal',
        path: 'Kyc/modals/KycRegionRestrictedModal.tsx',
    },
    '29-b-kycstatusdrawer': {
        expectSelector: OPEN_DIALOG,
        name: 'KycStatusDrawer (action-needed)',
        path: 'Kyc/KycStatusDrawer.tsx',
    },
    '32-c-cancelcardmodal': { name: 'CancelCardModal (confirm phase)', path: 'Card/CancelCardModal.tsx' },
    '33-c-cardlimiteditmodal': {
        expectSelector: OPEN_DIALOG,
        name: 'CardLimitEditDrawer',
        path: 'Card/CardLimitEditDrawer.tsx',
    },
    '34-c-lockcardmodal': { name: 'LockCardModal (lock)', path: 'Card/LockCardModal.tsx' },
    '35-c-googlewalletbutton': {
        name: 'Add to Google Wallet button (native Android only)',
        path: 'Card/GoogleWalletButton.tsx',
        expectSelector: 'button[aria-busy="false"]',
    },
    '35-c-googlewalletbutton-adding': {
        name: 'Add to Google Wallet button — adding (held pressed)',
        path: 'Card/GoogleWalletButton.tsx',
        captureState: ['isAdding=true'],
        expectSelector: 'button[aria-busy="true"]',
    },
    '35-c-applewalletrow': {
        name: 'Add to Apple Wallet row (native iOS only)',
        path: 'Card/AppleWalletRow.tsx',
        expectSelector: '[role="button"]:not([aria-disabled])',
    },
    '35-c-applewalletrow-adding': {
        name: 'Add to Apple Wallet row — adding (disabled)',
        path: 'Card/AppleWalletRow.tsx',
        captureState: ['isAdding=true'],
        expectSelector: '[role="button"][aria-disabled="true"]',
    },
    '36-c-badgedetailmodal': {
        expectSelector: OPEN_DIALOG,
        name: 'BadgeDetailDrawer',
        path: 'Badges/BadgeDetailDrawer.tsx',
    },
    '37-c-badgestatusdrawer': {
        expectSelector: OPEN_DIALOG,
        name: 'BadgeStatusDrawer',
        path: 'Badges/BadgeStatusDrawer.tsx',
    },
    '38-c-howtodepositmodal': {
        expectSelector: OPEN_DIALOG,
        name: 'HowToDepositDrawer',
        path: 'AddMoney/components/HowToDepositDrawer.tsx',
    },
    '39-c-onrampconfirmationmodal': {
        name: 'OnrampConfirmationModal',
        path: 'AddMoney/components/OnrampConfirmationModal.tsx',
    },
    '40-c-supportednetworksmodal': {
        expectSelector: OPEN_DIALOG,
        name: 'SupportedNetworksDrawer',
        path: 'AddMoney/components/SupportedNetworksDrawer.tsx',
    },
    '41-c-migrationdownloadmodal': {
        captureRoute: { route: '/home', fixture: DOWNLOAD_PROMPT_FIXTURE },
        name: 'MigrationDownloadModal (early)',
        path: 'Migration/MigrationDownloadModal.tsx',
    },
    '43-c-scantodownloadmodal': { name: 'ScanToDownloadModal', path: 'Migration/ScanToDownloadModal.tsx' },
    '44-c-otaupdatemodal': { name: 'OtaUpdateModal (normal)', path: 'Profile/components/OtaUpdateModal.tsx' },
    '45-c-residencechangemodal': {
        expectSelector: OPEN_DIALOG,
        name: 'ResidenceChangeDrawer',
        path: 'Profile/views/ResidenceChangeDrawer.tsx',
        captureState: ['approved=none'],
    },
    '45-d-residence-support-note': {
        expectSelector: OPEN_DIALOG,
        name: 'Residence approved: change through support',
        path: 'Profile/views/ResidenceChangeDrawer.tsx',
        captureState: ['approved=ES'],
    },
    '48-c-balancewarningmodal': {
        expectSelector: OPEN_DIALOG,
        name: 'BalanceWarningDrawer',
        path: 'Global/BalanceWarningDrawer/index.tsx',
    },
    '50-d-transactiondetailsdrawer': {
        expectSelector: OPEN_DIALOG,
        name: 'TransactionDetailsDrawer',
        path: 'TransactionDetails/TransactionDetailsDrawer.tsx',
    },
    '51-d-homeactiondrawers': {
        expectSelector: HOME_ADD_DRAWER_CHECKPOINT,
        captureRoute: { route: '/home?drawer=add', fixture: 'home-add-drawer' },
        name: 'HomeActionDrawers',
        path: 'features/home/components/HomeActionDrawers.tsx',
        blocked:
            'The home screen opens these drawers from its own action state, so nothing outside can force one open.',
    },
    '52-d-contributorsdrawer': {
        expectSelector: OPEN_DIALOG,
        name: 'ContributorsDrawer',
        path: 'features/payments/flows/contribute-pot/components/ContributorsDrawer.tsx',
        shotClickTestId: 'contributors-open',
    },
    '53-d-cancelsendlinkdrawer': {
        expectSelector: OPEN_DIALOG,
        name: 'CancelSendLinkDrawer',
        path: 'Global/CancelSendLinkDrawer/index.tsx',
    },
    '54-d-qrbottomdrawer': {
        camera: 'synthetic',
        expectSelector: '[role="dialog"][data-state="open"] [data-testid="qr-drawer-title"]',
        name: 'QRBottomDrawer',
        path: 'Global/QRBottomDrawer/index.tsx',
    },
    '54-e-qrbottomdrawer-share': {
        expectSelector: '[role="dialog"][data-state="open"] [data-testid="qr-drawer-title"]',
        name: 'QRBottomDrawer (expanded: QR, then the share button)',
        path: 'Global/QRBottomDrawer/index.tsx',
    },
    '55-d-supportdrawer': {
        expectSelector: '[role="dialog"] [data-testid="support-chat-failed"]',
        name: 'SupportDrawer (chat-failed)',
        path: 'Global/SupportDrawer/index.tsx',
    },
    '56-d-camerapermissionmodal': {
        expectSelector: OPEN_DIALOG,
        name: 'CameraPermissionDrawer',
        path: 'Global/QRScanner/CameraPermissionDrawer.tsx',
    },
    '57-d-raincooldownintromodal': {
        captureRoute: { route: '/home', fixture: 'home', event: 'rain:cooldown' },
        name: 'RainCooldownIntroModal',
        path: 'Global/RainCooldown/IntroModal.tsx',
        blocked: 'Opens from RainCooldownContext after a card-collateral event.',
    },
    '58-d-stalecardapprovalreenablemodal': {
        captureRoute: { route: '/home', fixture: 'home', event: 'rain:stale-card-approval' },
        name: 'StaleCardApprovalReEnableModal',
        path: 'Global/StaleCardApproval/ReEnableModal.tsx',
        blocked: 'Opens itself when the stale-approval check fails on a live card.',
    },
    '59-d-successviewdetailscard': {
        name: 'SuccessViewDetailsCard',
        path: 'Global/SuccessViewComponents/SuccessViewDetailsCard.tsx',
    },
    '60-d-offlinescreen': { name: 'OfflineScreen', path: 'Global/OfflineScreen/index.tsx' },
    '61-d-backenderrorscreen': { name: 'BackendErrorScreen', path: 'Global/BackendErrorScreen/index.tsx' },
    '61-d-backenderrorscreen-slow': {
        name: 'BackendErrorScreen, slow loading',
        path: 'Global/BackendErrorScreen/index.tsx',
    },
    '62-d-unsupportedwebviewscreen': {
        name: 'UnsupportedWebViewScreen',
        path: 'Global/UnsupportedWebViewScreen/index.tsx',
    },
    '63-d-emptystate': { name: 'EmptyState', path: 'Global/EmptyStates/EmptyState.tsx' },
    '64-d-nodataemptystate': { name: 'NoDataEmptyState', path: 'Global/EmptyStates/NoDataEmptyState.tsx' },
    '65-d-faqs': { name: 'FAQs', path: 'Global/FAQs/index.tsx' },
    '66-e-avatarpicker': {
        captureRoute: { fixture: 'avatar-picker' },
        name: 'Avatar picker',
        path: 'Avatar/AvatarPicker.tsx',
    },
    '67-e-provideemailstep': {
        expectSelector: '[data-testid="provide-email-form"]',
        name: 'Provide email',
        path: 'Kyc/ProvideEmailStep.tsx',
    },
    '68-e-bridgetosstep': { name: 'Bridge terms', path: 'Kyc/BridgeTosStep.tsx' },
    '71-e-kycprepchecklist-hosted': { name: 'Verification checklist — hosted', path: 'Kyc/KycPrepChecklist.tsx' },
    '72-e-kycfailedcontent-terminal': {
        name: 'Verification — terminal failure',
        path: 'Kyc/modals/KycFailedModal.tsx',
    },
    '73-e-rejectlabelslist': { name: 'Verification rejection reasons', path: 'Kyc/RejectLabelsList.tsx' },
    '74-e-kycactionrequired': { name: 'Verification — action required', path: 'Kyc/states/KycActionRequired.tsx' },
    '75-e-rateunavailable': { name: 'Exchange rate unavailable', path: 'Global/RateUnavailable/index.tsx' },
    '76-e-limitswarningcard-warning': {
        name: 'Transaction limits — warning',
        path: 'features/limits/components/LimitsWarningCard.tsx',
    },
    '77-e-limitswarningcard-error': {
        name: 'Transaction limits — error',
        path: 'features/limits/components/LimitsWarningCard.tsx',
    },
    '78-f-choice-guest-claim': {
        name: 'Guest claim — payment choices',
        path: 'Claim/Link/SendLinkActionList.tsx',
    },
    '79-f-choice-direct-send': {
        name: 'Direct send — payment choices',
        path: 'features/payments/shared/components/PaymentMethodActionList.tsx',
    },
    '80-f-choice-semantic-request': {
        name: 'Semantic request — payment choices',
        path: 'features/payments/shared/components/PaymentMethodActionList.tsx',
    },
    '81-f-choice-request-pot': {
        name: 'Request pot — payment choices',
        path: 'features/payments/flows/contribute-pot/components/RequestPotActionList.tsx',
    },
    '81-g-request-pot-partial': {
        name: 'Request pot — deposit card after a short external-wallet deposit',
        path: 'components/AddMoney/views/RhinoDeposit.view.tsx',
        captureState: ['received=33', 'asked=58.51'],
    },
    '82-e-card-creating': {
        expectsLoading: true,
        name: 'Card application — creating card',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=creating-card'],
        expectSelector: '[data-testid="app-page-surface-content"] h1',
    },
    '82-f-choice-card-requires-info': {
        name: 'Card application — more information required',
        path: 'Card/ApplicationStatusScreen.tsx',
    },
    '82-f-choice-card-needs-review': {
        name: 'Card application — card partner needs review',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=requires-info', 'reasonCode=card_needs_review'],
        expectSelector: '[data-testid="app-page-surface-content"] h1',
    },
    '82-g-card-tax-id': {
        name: 'Card application — tax ID requested',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=requires-info', 'actions=tax_identification_number'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '82-h-card-birth-date': {
        name: 'Card application — date of birth requested',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=requires-info', 'actions=birth_details'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '82-i-card-information-both': {
        name: 'Card application — tax ID first, date of birth next',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=requires-info', 'actions=tax_identification_number,birth_details'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '82-j-card-information-error': {
        name: 'Card application — information action failed to start',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=requires-info', 'actions=tax_identification_number', 'uploadError=retryable'],
        expectSelector: '[data-testid="app-page-surface-content"] [role="alert"]',
    },
    '82-k-card-hold-support': {
        name: 'Card on hold — support has to check the account',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=setup-hold', 'holdReason=sent-back'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '82-l-card-hold-review': {
        name: 'Card on hold — details in review, come back soon',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=setup-hold', 'holdReason=in-review'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '82-m-card-hold-id-check': {
        name: 'Card on hold — finish the ID check',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=setup-hold', 'holdReason=identity-restart', 'idCheck=start'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '82-n-card-hosted-still-pending': {
        name: 'Card application — hosted check still pending after return',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=requires-info', 'rainHosted=proofOfAddress', 'stillPendingAfterReturn=true'],
        expectSelector: '[data-testid="hosted-still-pending"]',
    },
    '82-o-card-hosted-settling': {
        expectsLoading: true,
        name: 'Card application — checking with card provider after return',
        path: 'Card/ApplicationStatusScreen.tsx',
        captureState: ['variant=requires-info', 'rainHosted=proofOfAddress', 'isSettling=true'],
        expectSelector: '[data-testid="hosted-settling"]',
    },
    'ars-setup-wait-add-money': {
        name: 'ARS account set-up — longer than 30 seconds, adding money',
        path: 'features/paperwork-verification/components/ArsSetupWaitScreen.tsx',
        captureState: ['takingLong=true', 'addingMoney=true'],
        expectSelector: '[data-testid="ars-setup-wait-crypto"]',
    },
    'ars-setup-wait-withdraw': {
        name: 'ARS account set-up — longer than 30 seconds, not adding money',
        path: 'features/paperwork-verification/components/ArsSetupWaitScreen.tsx',
        captureState: ['takingLong=true', 'addingMoney=false'],
        expectSelector: '[data-testid="ars-setup-wait-home"]',
    },
    '92-f-withdraw-amount-error': {
        name: 'Bank withdrawal — amount below minimum',
        path: 'features/withdraw/views/WithdrawAmountView.tsx',
        captureState: ['amount=0.01', 'error=minimum', 'continueDisabled=true'],
        expectSelector: '[data-testid="app-page-surface-content"] [role="alert"]',
    },
    '83-f-choice-residence-restricted': {
        name: 'Setup payment plan — restricted residence',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
    },
    '84-f-choice-public-profile-guest': {
        name: 'Public profile — guest actions',
        path: 'Profile/components/PublicProfile.tsx',
    },
    '85-f-choice-claim-error': {
        name: 'Claim error — recovery actions',
        path: 'Claim/Generic/ClaimError.view.tsx',
    },
    '86-f-choice-not-found': { name: 'Not found — recovery actions', path: 'app/not-found.tsx' },
    '87-f-request-created': {
        name: 'Request link — created',
        path: 'Request/link/views/RequestCreatedView.tsx',
    },
    '88-f-request-bank-currency': {
        name: 'Request link — bank currency chooser',
        path: 'features/payments/flows/contribute-pot/components/BankTransferChooserDrawer.tsx',
        shotClickTestId: 'bank-transfer-chooser',
        expectSelector: '[role="dialog"]:not([aria-modal="false"])',
    },
    '89-f-withdraw-review-insufficient': {
        name: 'Withdrawal review — insufficient balance before confirmation',
        path: 'features/withdraw/views/ConfirmWithdrawView.tsx',
        captureState: ['insufficientBalance=true', 'processing=false'],
        expectSelector: '[data-testid="withdraw-insufficient-balance"]',
    },
    '90-f-withdraw-review-processing': {
        expectsLoading: true,
        name: 'Withdrawal review — processing after balance refresh',
        path: 'features/withdraw/views/ConfirmWithdrawView.tsx',
        captureState: ['insufficientBalance=true', 'processing=true'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '92-f-deposit-account-closed': {
        name: 'Manteca deposit — account closed',
        path: 'Common/MantecaAccountUnavailable.tsx',
        captureState: ['code=MANTECA_ACCOUNT_REJECTED', 'action=deposit', 'country=BR', 'kyc=false'],
        expectSelector: '[data-testid="app-page-surface-content"] [role="alert"]',
    },
    '93-f-withdraw-account-closed': {
        name: 'Manteca withdrawal — account closed',
        path: 'Common/MantecaAccountUnavailable.tsx',
        captureState: ['code=MANTECA_ACCOUNT_REJECTED', 'action=withdraw', 'country=AR', 'kyc=false'],
        expectSelector: '[data-testid="app-page-surface-content"] [role="alert"]',
    },
    '94-f-pix-deposit': {
        name: 'Pix deposit — the dynamic code',
        path: 'features/pix/components/PixQrDeposit.tsx',
        captureState: ['amountBrl=100', 'expiresAt=+10 min'],
        // the signed-in Brazilian resident the CPF line's avatar is drawn for
        shotFixture: 'pix-deposit-amount',
        expectSelector: '[data-testid="app-page-surface-content"] canvas, [data-testid="app-page-surface-content"] svg',
    },
    '94-g-pix-withdraw-on-its-way': {
        expectsLoading: true,
        name: 'Pix withdrawal — funded, the provider pays: the shared payment loader',
        path: 'features/pix/components/PixWithdrawOutcome.tsx',
        captureState: ['phase=funded', 'entry=PENDING', 'quoted arrival=60 s'],
        shotFixture: 'pix-withdraw-unconfirmed',
        expectSelector: '[data-testid="app-page-surface-content"] [role="status"]',
    },
    '94-h-pix-withdraw-arrived-to': {
        name: 'Pix withdrawal — arrived: the shared success view, key and bank named',
        path: 'features/pix/components/PixWithdrawOutcome.tsx',
        captureState: ['phase=funded', 'entry=COMPLETED', 'key=11144477735', 'bank=Banco Inter'],
        shotFixture: 'pix-withdraw-arrived',
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '94-i-pix-withdraw-arrived-unnamed': {
        name: 'Pix withdrawal — arrived, no bank named: the key alone',
        path: 'features/pix/components/PixWithdrawOutcome.tsx',
        captureState: ['phase=funded', 'entry=COMPLETED', 'key=11144477735', 'bank=none'],
        shotFixture: 'pix-withdraw-arrived',
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '94-j-pix-review-quote-moved': {
        name: 'Pix withdrawal form — the opened quote moved, confirm again',
        path: 'features/pix/components/PixWithdrawForm.tsx',
        captureState: ['phase=reconfirm'],
        expectSelector: '[data-testid="app-page-surface-content"] [role="alert"]',
    },
    '94-k-pix-review-after-init': {
        name: 'Pix withdrawal form — the opened quote expired before the signature',
        path: 'features/pix/components/PixWithdrawForm.tsx',
        captureState: ['phase=idle', 'lockedAfterInit=true', 'error=quoteExpired'],
        expectSelector: '[data-testid="app-page-surface-content"] [role="alert"]',
    },
    '94-l-pix-withdraw-stuck': {
        name: 'Pix withdrawal — funded, but the withdrawal ended with no recovery',
        path: 'features/pix/components/PixWithdrawOutcome.tsx',
        captureState: ['phase=funded', 'entry=CANCELLED', 'outcome=stuck'],
        shotFixture: 'pix-withdraw-not-sent',
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '94-m-pix-withdraw-past-arrival': {
        name: 'Pix withdrawal — still open past the quoted arrival time: on its way, with Done',
        path: 'features/pix/components/PixWithdrawOutcome.tsx',
        captureState: ['phase=funded', 'entry=PENDING', 'quoted arrival=0 s', 'destination=Banco Inter · Ana Souza'],
        shotFixture: 'pix-withdraw-unconfirmed',
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '94-n-pix-withdraw-past-arrival-unnamed': {
        name: 'Pix withdrawal — still open past the quoted arrival time, no holder named',
        path: 'features/pix/components/PixWithdrawOutcome.tsx',
        captureState: ['phase=funded', 'entry=PENDING', 'quoted arrival=0 s', 'destination=none'],
        shotFixture: 'pix-withdraw-unconfirmed',
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '94-o-qr-pay-pending': {
        name: 'QR pay — the provider is still confirming: pending, do not pay again',
        path: 'components/QRPay/QRPaymentStatusView.tsx',
        captureState: ['status=processing', 'payment=PADARIA CENTRAL R$ 55 / $10'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '94-p-qr-pay-refunded': {
        name: 'QR pay — refunded: the dollars are back in the balance',
        path: 'components/QRPay/QRPaymentStatusView.tsx',
        captureState: ['status=refunded', 'payment=PADARIA CENTRAL R$ 55 / $10'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '94-q-qr-pay-failed': {
        name: 'QR pay — failed: check Activity before paying again',
        path: 'components/QRPay/QRPaymentStatusView.tsx',
        captureState: ['status=failed', 'payment=PADARIA CENTRAL R$ 55 / $10'],
        expectSelector: '[data-testid="app-page-surface-content"] button',
    },
    '70-d-activationctas-outbound': {
        name: 'First-payment chooser',
        path: 'Home/FirstPaymentChooser.tsx',
        shotFixture: 'card-access',
        shotClickTestId: 'checklist-first-payment',
        expectSelector: '[role="dialog"]:not([aria-modal="false"])',
    },
    '66-d-backupfaqlosephone': { name: 'Backup FAQ — lose phone', path: 'Profile/BackupFaqDrawers.tsx' },
    '67-d-backupfaqchangephone': { name: 'Backup FAQ — change phone', path: 'Profile/BackupFaqDrawers.tsx' },
    '68-d-backupfaqexportkeys': { name: 'Backup FAQ — export keys', path: 'Profile/BackupFaqDrawers.tsx' },
}

export const SURFACE_IDS = Object.keys(SURFACE_META).sort()

/**
 * The redesigned sign-up (TASK-25016), one surface per step and seed. They are captured through the
 * `setup-redesign-<screen>-<state>` fixtures, not as surfaces of their own, so they stay out of SURFACE_META.
 */
export const SETUP_REDESIGN_SURFACES: Record<string, SurfaceMeta> = {
    'setup-redesign-landing': {
        name: 'Sign-up redesign: 01 Landing',
        path: 'Setup/redesign/Landing/LandingScreen.tsx',
    },
    'setup-redesign-username': {
        name: 'Sign-up redesign: 02 Username',
        path: 'Setup/redesign/Username/UsernameScreen.tsx',
    },
    'setup-redesign-username-return': {
        name: 'Sign-up redesign: 02 Username, back with a name',
        path: 'Setup/redesign/Username/UsernameScreen.tsx',
    },
    'setup-redesign-passkey': {
        name: 'Sign-up redesign: 03 Passkey',
        path: 'Setup/redesign/Passkey/PasskeyScreen.tsx',
    },
    'setup-redesign-passkey-second-cancel': {
        name: 'Sign-up redesign: 03 Passkey, second Android cancel',
        path: 'Setup/redesign/Passkey/PasskeyScreenView.tsx',
    },
    'setup-redesign-passkey-took-too-long': {
        name: 'Sign-up redesign: 03 Passkey, the sheet took too long',
        path: 'Setup/redesign/Passkey/PasskeyScreenView.tsx',
    },
    'setup-redesign-passkey-left-app': {
        name: 'Sign-up redesign: 03 Passkey, left the app mid-sheet',
        path: 'Setup/redesign/Passkey/PasskeyScreenView.tsx',
    },
    'setup-redesign-passkey-check-screen-lock': {
        name: 'Sign-up redesign: 03 Passkey, pre-check found no screen lock',
        path: 'Setup/redesign/Passkey/PasskeyScreenView.tsx',
    },
    'setup-redesign-passkey-check-no-provider': {
        name: 'Sign-up redesign: 03 Passkey, pre-check found no password manager',
        path: 'Setup/redesign/Passkey/PasskeyScreenView.tsx',
    },
    'setup-redesign-passkey-failed-android': {
        name: 'Sign-up redesign: 03 Passkey, Android could not set one up',
        path: 'Setup/redesign/Passkey/PasskeyScreenView.tsx',
    },
    'setup-redesign-passkey-cannot-create-other': {
        name: 'Sign-up redesign: 03 Passkey, password manager refused on Android web',
        path: 'Setup/redesign/Passkey/PasskeyScreenView.tsx',
    },
    'setup-redesign-passkey-login-recovery': {
        name: 'Sign-up redesign: 03 Passkey, Log in found no passkey',
        path: 'Setup/redesign/Passkey/PasskeyScreenView.tsx',
    },
    'setup-redesign-invite': { name: 'Sign-up redesign: 04 Invite', path: 'Setup/redesign/Invite/InviteScreen.tsx' },
    'setup-redesign-invite-found': {
        name: 'Sign-up redesign: 04 Invite, back with an inviter',
        path: 'Setup/redesign/Invite/InviteScreen.tsx',
    },
    'setup-redesign-invite-invited': {
        name: 'Sign-up redesign: 04 Invite, opened from an invite link',
        path: 'Setup/redesign/Invite/InviteScreen.tsx',
    },
    'setup-redesign-invite-acquisition': {
        name: 'Sign-up redesign: 04 Invite, after an invite page view',
        path: 'Setup/redesign/Invite/InviteScreen.tsx',
    },
    'setup-redesign-accounts': {
        name: 'Sign-up redesign: 05 Accounts',
        path: 'Setup/redesign/Accounts/AccountsScreen.tsx',
    },
    'setup-redesign-card': { name: 'Sign-up redesign: 06 Card', path: 'Setup/redesign/Card/CardScreen.tsx' },
    'setup-redesign-residence': {
        name: 'Sign-up redesign: 07 Residence',
        path: 'Setup/redesign/Residence/ResidenceScreen.tsx',
    },
    'setup-redesign-residence-empty': {
        name: 'Sign-up redesign: 07 Residence, nothing chosen',
        path: 'Setup/redesign/Residence/ResidenceScreen.tsx',
    },
    'setup-redesign-residence-differ': {
        name: 'Sign-up redesign: 07 Residence, two countries',
        path: 'Setup/redesign/Residence/ResidenceScreen.tsx',
    },
    'setup-redesign-residence-refused': {
        name: 'Sign-up redesign: 07 Residence, refused passport',
        path: 'Setup/redesign/Residence/ResidenceScreen.tsx',
    },
    'setup-redesign-plan': {
        name: 'Sign-up redesign: 08 Payment plan',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
    },
    'setup-redesign-plan-filled': {
        name: 'Sign-up redesign: 08 Payment plan, both chosen',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
    },
    'setup-redesign-plan-single': {
        name: 'Sign-up redesign: 08 Payment plan, one way to spend',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
    },
    'setup-redesign-plan-us': {
        name: 'Sign-up redesign: 08 Payment plan, US resident (QR row names Argentina and Brazil)',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
    },
    'setup-redesign-plan-pt': {
        name: 'Sign-up redesign: 08 Payment plan, Portugal resident (plain QR row)',
        path: 'Setup/redesign/PaymentPlan/PaymentPlanScreen.tsx',
    },
    'setup-redesign-email': { name: 'Sign-up redesign: 09 Email', path: 'Setup/redesign/Email/EmailScreen.tsx' },
    'setup-redesign-email-filled': {
        name: 'Sign-up redesign: 09 Email, prefilled',
        path: 'Setup/redesign/Email/EmailScreen.tsx',
    },
    'setup-redesign-email-typo': {
        name: 'Sign-up redesign: 09 Email, domain typo',
        path: 'Setup/redesign/Email/EmailScreen.tsx',
    },
    'setup-redesign-notifications': {
        name: 'Sign-up redesign: 10 Notifications',
        path: 'Setup/redesign/Notifications/NotificationsScreen.tsx',
    },
    'setup-redesign-final': {
        name: 'Sign-up redesign: 11 Final confirm',
        path: 'Setup/redesign/FinalConfirm/FinalConfirmScreen.tsx',
    },
    'setup-redesign-final-finish': {
        name: 'Sign-up redesign: 11 Final confirm on /setup/finish',
        path: 'Setup/redesign/FinalConfirm/FinalConfirmScreen.tsx',
    },
    'setup-redesign-celebration': {
        name: 'Sign-up redesign: 12 Celebration',
        path: 'Setup/redesign/Celebration/CelebrationScreen.tsx',
    },
    'setup-redesign-celebration-claim': {
        name: 'Sign-up redesign: 12 Celebration after a claim link',
        path: 'Setup/redesign/Celebration/CelebrationScreen.tsx',
    },
}
