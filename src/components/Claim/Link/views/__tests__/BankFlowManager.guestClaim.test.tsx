/**
 * BankFlowManager — guest claim straight to a bank (TASK-22936).
 *
 * A guest has no account and no session. The bank account is created on the
 * link sender's Bridge customer and the payout runs under it, so the only
 * authorization is the link itself: every guest call carries a signature from
 * the link's key, and no sender id ever leaves the device. Refusals come back
 * with stable codes that must show their own copy.
 *
 * The signed-in claim at the end signs the same claim message (TASK-25241):
 * the link's pubKey is public on chain, so the API needs the link key's proof
 * from a signed-in claimer too.
 */
import React from 'react'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { verifyMessage } from 'viem'
import { BankFlowManager } from '../BankFlowManager.view'
import { getCountryFromPath } from '@/utils/bridge.utils'
import { generateKeysFromString } from '@/utils/peanut-link.utils'
import { guestBankAccountMessage, guestBankClaimMessage } from '@/utils/guest-claim.utils'
import { createGuestClaimExternalAccount } from '@/app/actions/external-accounts'
import { confirmOfframp, createOfframp, createOfframpForGuest } from '@/app/actions/offramp'
import { addBankAccount, getUserById } from '@/app/actions/users'

const ctx: Record<string, any> = {}
function resetCtx() {
    Object.keys(ctx).forEach((k) => delete ctx[k])
    Object.assign(ctx, {
        flowStep: 'bank-details-form',
        setFlowStep: jest.fn((step: string | null) => {
            ctx.flowStep = step
        }),
        selectedCountry: getCountryFromPath('usa'),
        setSelectedCountry: jest.fn(),
        setClaimType: jest.fn(),
        setBankDetails: jest.fn(),
        justCompletedKyc: false,
        setJustCompletedKyc: jest.fn(),
        setShowVerificationModal: jest.fn(),
    })
}
jest.mock('@/context/ClaimBankFlowContext', () => ({
    ClaimBankFlowStep: {
        SavedAccountsList: 'saved-accounts-list',
        BankDetailsForm: 'bank-details-form',
        BankConfirmClaim: 'bank-confirm-claim',
        BankCountryList: 'bank-country-list',
    },
    useClaimBankFlow: () => ctx,
}))

// The form hands the view what a guest typed for a US account.
const GUEST_PAYLOAD = {
    accountType: 'us',
    accountNumber: '123456789',
    routingNumber: '021000021',
    countryCode: 'USA',
    countryName: 'united states',
    accountOwnerType: 'individual',
    accountOwnerName: { firstName: 'Guest', lastName: 'Claimer' },
}
const GUEST_RAW = {
    name: '',
    firstName: 'Guest',
    lastName: 'Claimer',
    email: '',
    accountNumber: '123456789',
    routingNumber: '021000021',
    bic: '',
    sortCode: '',
    clabe: '',
    iban: '',
    street: '',
    city: '',
    state: '',
    postalCode: '',
    country: 'USA',
}
let formResult: { error?: string } | undefined
jest.mock('@/components/AddWithdraw/DynamicBankAccountForm', () => ({
    DynamicBankAccountForm: (props: any) => (
        <button
            data-testid="submit-form"
            onClick={async () => {
                formResult = await props.onSuccess(GUEST_PAYLOAD, GUEST_RAW)
            }}
        >
            Submit
        </button>
    ),
}))
jest.mock('@/components/Claim/Link/views/Confirm.bank-claim.view', () => ({
    ConfirmBankClaimView: (props: any) => (
        <div>
            <button data-testid="confirm-claim" data-processing={props.isProcessing} onClick={props.onConfirm}>
                Confirm
            </button>
            {props.error && (
                <p data-testid="claim-error" data-fee-change={!!props.isFeeChange}>
                    {props.error}
                </p>
            )}
            {props.fee && <p data-testid="claim-fee">{`${props.fee.feeUsd} ${props.fee.bankReceivesUsd}`}</p>}
            {props.onOtherMethod && <button data-testid="other-method" onClick={props.onOtherMethod} />}
            {props.onAddBankAccountAgain && (
                <button data-testid="add-account-again" onClick={props.onAddBankAccountAgain} />
            )}
        </div>
    ),
}))

jest.mock('@/app/actions/external-accounts', () => ({ createGuestClaimExternalAccount: jest.fn() }))
jest.mock('@/app/actions/offramp', () => ({
    confirmOfframp: jest.fn(),
    createOfframp: jest.fn(),
    createOfframpForGuest: jest.fn(),
}))
jest.mock('@/app/actions/users', () => ({
    addBankAccount: jest.fn(),
    getUserById: jest.fn(),
    getBridgeTosLink: async () => ({ data: { tosLink: 'https://compliance.test/tos' } }),
}))
// the fee table a signed-in claimer reads (TASK-26216); [] is a guest, or no answer
let mockSpeedOptions: Array<Record<string, unknown>> = []
const mockSpeedArgs: Array<{ enabled: boolean }> = []
jest.mock('@/features/withdraw/useUsdPayoutSpeeds', () => ({
    useUsdPayoutSpeeds: (args: { enabled: boolean }) => {
        mockSpeedArgs.push(args)
        return { options: args.enabled ? mockSpeedOptions : [], isReady: true, applyFreshFee: jest.fn() }
    },
}))
jest.mock('@/hooks/useDetermineBankClaimType', () => ({
    BankClaimType: {
        GuestBankClaim: 'guest-bank-claim',
        UserBankClaim: 'user-bank-claim',
        ReceiverKycNeeded: 'receiver-kyc-needed',
        GuestKycNeeded: 'guest-kyc-needed',
    },
    useDetermineBankClaimType: () => ({ claimType: mockSignedIn.claimType }),
}))
// Guest by default; the signed-in test switches all three.
const mockSignedIn: { claimType: string; user: unknown; gateKind: string } = {
    claimType: 'guest-bank-claim',
    user: null,
    gateKind: 'loading',
}
const mockFetchUser = jest.fn()
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockSignedIn.user, fetchUser: mockFetchUser }),
    useOptionalAuth: () => ({ user: mockSignedIn.user }),
}))
jest.mock('@/context/loadingStates.context', () => {
    const { createContext } = jest.requireActual('react')
    return { loadingStateContext: createContext({ isLoading: false, setLoadingState: jest.fn() }) }
})
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('@/hooks/useSavedAccounts', () => ({
    __esModule: true,
    default: () => ({ status: 'ready', accounts: [] }),
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({ handleInitiateKyc: jest.fn(), showWrapper: false, isLoading: false, error: null }),
    resolveBridgeTosClose: async (fetchUser: () => Promise<unknown>) => {
        await fetchUser()
        return 'accepted'
    },
}))
// react-query tells its readers of a new profile in a later task, and they render at once
let mockProfileVersion = 0
const mockProfileReaders = new Set<() => void>()
const refreshProfile = (change: () => void) => async () => {
    change()
    mockProfileVersion += 1
    setTimeout(() => mockProfileReaders.forEach((tell) => tell()), 0)
}
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => {
        jest.requireActual('react').useSyncExternalStore(
            (tell: () => void) => {
                mockProfileReaders.add(tell)
                return () => mockProfileReaders.delete(tell)
            },
            () => mockProfileVersion
        )
        const kind = mockSignedIn.gateKind
        // the deposit gate is another bank account of the user, which works
        return { gateFor: (feature: string) => ({ kind: feature === 'deposit' ? 'ready' : kind }) }
    },
}))
jest.mock('@/hooks/useResidenceRestrictions', () => ({ useResidenceRestrictions: () => ({ banking: false }) }))
jest.mock('@/utils/capability-gate', () => ({
    gateRemedy: (...args: [never]) => jest.requireActual('@/utils/capability-gate').gateRemedy(...args),
    isDuplicateAccountGate: () => false,
    getKycModalVariant: () => 'needs_kyc',
    getGateUserMessage: () => undefined,
    getGateReasonCode: () => undefined,
}))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({ InitiateKycModal: () => null }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
// the terms step is real; only Bridge's page is not
jest.mock('@/components/Global/IframeWrapper', () => ({
    __esModule: true,
    default: ({ visible, onClose }: { visible: boolean; onClose: (source: string) => void }) =>
        visible ? <button data-testid="terms-accepted" onClick={() => onClose('tos_accepted')} /> : null,
}))
jest.mock('@/components/Kyc/BridgeTermsCard', () => ({ BridgeTermsCard: () => null }))
jest.mock('@/features/paperwork-verification/analytics', () => ({ useKycControl: () => ({ track: jest.fn() }) }))
jest.mock('@/components/Common/SavedAccountsView', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Common/CountryListRouter', () => ({ CountryListRouter: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Invites/badge-campaign-context', () => ({ badgeCampaignForLegacyWire: () => undefined }))
const mockClaimLink = jest.fn()
jest.mock('@/components/Claim/useClaimLink', () => ({
    __esModule: true,
    default: () => ({ claimLink: mockClaimLink }),
}))
jest.mock('@/hooks/useFriendlyError', () => ({ useFriendlyError: () => (e: unknown) => String(e) }))
jest.mock('@/utils/peanut-claim.utils', () => ({
    getContractAddress: () => '0x0',
    getLatestContractVersion: () => 'v4.3',
}))
jest.mock('@/utils/bridge-accounts.utils', () => ({
    getBridgeChainName: () => 'arbitrum',
    getBridgeTokenName: () => 'usdc',
}))
jest.mock('@/utils/withdraw.utils', () => ({ getCountryCodeForWithdraw: () => 'USA' }))
jest.mock('@/utils/general.utils', () => ({ formatTokenAmount: (n: number) => String(n) }))
jest.mock('@/services/sendLinks', () => ({ sendLinksApi: {} }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: jest.fn() }),
}))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const LINK_SECRET = 'guest-bank-claim-secret'
const claimLinkData: any = {
    link: `https://peanut.me/claim?c=42161&v=v4.3&i=3#p=${LINK_SECRET}`,
    sender: { userId: 'sender-1' },
    senderAddress: '0xsender',
    amount: 25500000n,
    tokenDecimals: 6,
    tokenSymbol: 'USDC',
    tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    chainId: '42161',
}
const props: any = { claimLinkData, onCustom: jest.fn(), setTransactionHash: jest.fn() }
const linkPubKey = generateKeysFromString(LINK_SECRET).address

const mockCreateAccount = createGuestClaimExternalAccount as jest.Mock
const mockCreateGuestOfframp = createOfframpForGuest as jest.Mock

async function submitForm() {
    await act(async () => {
        fireEvent.click(screen.getByTestId('submit-form'))
    })
}

async function reachConfirmAndClaim() {
    await submitForm()
    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })
}

function signedBy(address: string, message: string, signature: string) {
    return verifyMessage({ address: address as `0x${string}`, message, signature: signature as `0x${string}` })
}

beforeEach(() => {
    jest.clearAllMocks()
    resetCtx()
    Object.assign(mockSignedIn, { claimType: 'guest-bank-claim', user: null, gateKind: 'loading' })
    formResult = undefined
    mockSpeedOptions = []
    mockSpeedArgs.length = 0
    mockCreateAccount.mockResolvedValue({ id: 'ext-1', account_type: 'us', last_4: '6789' })
})

test('adds the account with a link-key signature and never looks up the sender', async () => {
    render(<BankFlowManager {...props} />)
    await submitForm()

    expect(mockCreateAccount).toHaveBeenCalledTimes(1)
    const [pubKey, signature, payload] = mockCreateAccount.mock.calls[0]
    expect(pubKey).toBe(linkPubKey)
    expect(await signedBy(linkPubKey, guestBankAccountMessage(linkPubKey), signature)).toBe(true)
    expect(payload).toEqual(expect.objectContaining({ accountType: 'us', country: 'USA' }))
    expect(getUserById).not.toHaveBeenCalled()
    expect(ctx.flowStep).toBe('bank-confirm-claim')
})

test('claims the exact link amount, signed for that account, with no sender id in the body', async () => {
    mockCreateGuestOfframp.mockResolvedValue({ error: 'stop here', code: 'GUEST_CLAIM_ALREADY_CLAIMED' })
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()

    expect(mockCreateGuestOfframp).toHaveBeenCalledTimes(1)
    const body = mockCreateGuestOfframp.mock.calls[0][0]
    expect(body).toEqual(
        expect.objectContaining({
            amount: '25.5',
            sendLinkPubKey: linkPubKey,
            beneficiaryName: 'Guest Claimer',
            destination: expect.objectContaining({ externalAccountId: 'ext-1' }),
        })
    )
    expect(body).not.toHaveProperty('userId')
    expect(body).not.toHaveProperty('onBehalfOf')
    expect(await signedBy(linkPubKey, guestBankClaimMessage(linkPubKey, 'ext-1'), body.signature)).toBe(true)
})

test.each([
    ['over the limit', 'GUEST_CLAIM_OVER_LIMIT', 400, 'bank.guestErrors.overLimit'],
    ['a duplicate claim', 'GUEST_CLAIM_ALREADY_CLAIMED', 409, 'bank.guestErrors.alreadyClaimed'],
    ['an ineligible sender', 'GUEST_CLAIM_SENDER_NOT_ELIGIBLE', 409, 'bank.guestErrors.unsupported'],
    ['an amount banks cannot receive', 'BANK_PAYOUT_AMOUNT_REFUSED', 422, 'bank.guestErrors.amountNotPayable'],
    ['the residence block (403, no code)', undefined, 403, 'bank.guestErrors.unsupported'],
])('%s shows its own copy', async (_case, code, status, copy) => {
    mockCreateGuestOfframp.mockResolvedValue({ error: 'raw API message', code, status })
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()

    expect(screen.getByTestId('claim-error')).toHaveTextContent(copy)
})

test('an unsupported account refusal is returned to the form with its copy', async () => {
    mockCreateAccount.mockResolvedValue({ error: 'Bank transfers are not available', status: 403 })
    render(<BankFlowManager {...props} />)
    await submitForm()

    expect(formResult).toEqual({ error: 'bank.guestErrors.unsupported' })
    expect(ctx.flowStep).toBe('bank-details-form')
})

test('claims on-chain to the deposit address and skips the login-only confirm call', async () => {
    mockCreateGuestOfframp.mockResolvedValue({
        data: { transferId: 'transfer-1', depositInstructions: { toAddress: '0xdeposit' } },
    })
    mockClaimLink.mockResolvedValue('0xclaimtx')
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()

    expect(mockClaimLink).toHaveBeenCalledWith(expect.objectContaining({ address: '0xdeposit' }))
    expect(confirmOfframp).not.toHaveBeenCalled()
    expect(props.onCustom).toHaveBeenCalledWith('SUCCESS')
})

test('a guest learns the fee from the refusal, and only a second confirm sends it: one claim', async () => {
    const staleFee = { feeUsd: '1.13', bankReceivesUsd: '24.37', totalUsd: '25.50' }
    mockCreateGuestOfframp
        .mockResolvedValueOnce({ error: 'raw API message', code: 'FEE_QUOTE_STALE', status: 409, staleFee })
        .mockResolvedValueOnce({
            data: { transferId: 'transfer-1', depositInstructions: { toAddress: '0xdeposit' } },
        })
    mockClaimLink.mockResolvedValue('0xclaimtx')
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()

    expect(mockSpeedArgs.some(({ enabled }) => enabled)).toBe(false)
    expect(mockCreateGuestOfframp.mock.calls[0][0]).not.toHaveProperty('quotedFeeUsd')
    expect(screen.getByTestId('claim-error')).toHaveTextContent('bank.feeChanged')
    expect(screen.getByTestId('claim-error')).toHaveAttribute('data-fee-change', 'true')
    expect(screen.getByTestId('claim-fee')).toHaveTextContent('1.13 24.37')
    expect(mockClaimLink).not.toHaveBeenCalled()

    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })
    expect(mockCreateGuestOfframp.mock.calls[1][0]).toMatchObject({ quotedFeeUsd: '1.13' })
    expect(mockClaimLink).toHaveBeenCalledTimes(1)
})

const signIn = () => {
    Object.assign(mockSignedIn, {
        claimType: 'user-bank-claim',
        user: { user: { userId: 'claimer-1', bridgeCustomerId: 'cust-claimer', fullName: 'Link Claimer' } },
        gateKind: 'ready',
    })
    ;(addBankAccount as jest.Mock).mockResolvedValue({
        data: {
            id: 'account-1',
            type: 'us',
            identifier: '123456789',
            bridgeAccountId: 'ext-1',
            details: { accountOwnerName: 'Link Claimer', countryCode: 'USA' },
        },
    })
}

test('a signed-in claimer sees the fee before confirming, and sends it', async () => {
    signIn()
    mockSpeedOptions = [
        {
            speed: 'ach',
            quote: { feeUsd: '1.13', bankReceivesUsd: '24.37', totalUsd: '25.50' },
            minimumUsd: '2.13',
            block: null,
        },
    ]
    ;(createOfframp as jest.Mock).mockResolvedValue({ error: 'stop here' })
    render(<BankFlowManager {...props} />)
    await submitForm()
    expect(screen.getByTestId('claim-fee')).toHaveTextContent('1.13 24.37')
    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })
    expect((createOfframp as jest.Mock).mock.calls[0][0]).toMatchObject({ quotedFeeUsd: '1.13' })
})

const termsStep = () => screen.queryByText('bridgeTos.title')
const acceptTerms = async (change: () => void) => {
    fireEvent.click(screen.getByTestId('confirm-claim'))
    fireEvent.click(screen.getByRole('button', { name: 'continue' }))
    const accept = await screen.findByTestId('terms-accepted')
    mockFetchUser.mockImplementation(refreshProfile(change))
    fireEvent.click(accept)
    await waitFor(() => expect(termsStep()).toBeNull())
}

// the terms step continues the claim by itself
test.each([
    ['0.00', '0.30', false],
    ['0.30', '0.30', true],
])('terms accepted after a tap at $%s, with $%s now: claims without a new tap is %s', async (shown, now, claims) => {
    signIn()
    const at = (feeUsd: string) => [
        {
            speed: 'ach',
            quote: { feeUsd, bankReceivesUsd: '25.20', totalUsd: '25.50' },
            minimumUsd: '1.00',
            hasPayoutFee: true,
            block: null,
        },
    ]
    mockSpeedOptions = at(shown)
    ;(createOfframp as jest.Mock).mockResolvedValue({ error: 'stop here' })
    const view = render(<BankFlowManager {...props} />)
    await submitForm()
    mockSignedIn.gateKind = 'accept-tos'
    view.rerender(<BankFlowManager {...props} />)
    await acceptTerms(() => {
        mockSignedIn.gateKind = 'ready'
        mockSpeedOptions = at(now)
    })
    await screen.findByTestId('claim-error')
    expect(createOfframp).toHaveBeenCalledTimes(claims ? 1 : 0)
    if (claims) return

    expect(screen.getByTestId('claim-error')).toHaveTextContent('bank.feeChanged')
    expect(screen.getByTestId('claim-error')).toHaveAttribute('data-fee-change', 'true')
    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })
    expect((createOfframp as jest.Mock).mock.calls[0][0]).toMatchObject({ quotedFeeUsd: now })
})

test('an account that still asks for the terms after the acceptance goes back to the review', async () => {
    signIn()
    const view = render(<BankFlowManager {...props} />)
    await submitForm()
    mockSignedIn.gateKind = 'accept-tos'
    view.rerender(<BankFlowManager {...props} />)
    await acceptTerms(() => {})
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))))
    expect(termsStep()).toBeNull()
    expect(createOfframp).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('confirm-claim'))
    expect(termsStep()).toBeInTheDocument()
})

test('a second tap while the claim is being confirmed claims nothing more', async () => {
    signIn()
    ;(createOfframp as jest.Mock).mockResolvedValue({
        data: { transferId: 'transfer-1', depositInstructions: { toAddress: '0xdeposit' } },
    })
    mockClaimLink.mockResolvedValue('0xclaimtx')
    let confirmed = () => {}
    ;(confirmOfframp as jest.Mock).mockReturnValue(new Promise<void>((resolve) => (confirmed = resolve)))
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()
    await waitFor(() => expect(confirmOfframp).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('confirm-claim')).toHaveAttribute('data-processing', 'true')

    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })
    expect(createOfframp).toHaveBeenCalledTimes(1)
    await act(async () => confirmed())
    expect(props.onCustom).toHaveBeenCalledTimes(1)
})

test('a link that does not cover the fee is refused before anything is created', async () => {
    signIn()
    mockSpeedOptions = [
        {
            speed: 'ach',
            quote: { feeUsd: '1.01', bankReceivesUsd: '0.49', totalUsd: '1.50' },
            minimumUsd: '2.01',
            block: 'belowMinimum',
        },
    ]
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()
    expect(screen.getByTestId('claim-error')).toHaveTextContent('errors.minimumWithdrawal')
    expect(createOfframp).not.toHaveBeenCalled()
    expect(screen.getByTestId('other-method')).toBeInTheDocument()
})

test('a signed-in claim signs the claim for its account with the link key', async () => {
    signIn()
    ;(createOfframp as jest.Mock).mockResolvedValue({ error: 'stop here' })
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()

    expect(createOfframp).toHaveBeenCalledTimes(1)
    const body = (createOfframp as jest.Mock).mock.calls[0][0]
    expect(body).toEqual(
        expect.objectContaining({
            sendLinkPubKey: linkPubKey,
            destination: expect.objectContaining({ externalAccountId: 'ext-1' }),
        })
    )
    expect(await signedBy(linkPubKey, guestBankClaimMessage(linkPubKey, 'ext-1'), body.sendLinkSignature)).toBe(true)
})

test('a signed-in claim of an amount banks cannot receive points to a wallet and claims nothing', async () => {
    Object.assign(mockSignedIn, {
        claimType: 'user-bank-claim',
        user: { user: { userId: 'claimer-1', bridgeCustomerId: 'cust-claimer', fullName: 'Link Claimer' } },
        gateKind: 'ready',
    })
    ;(addBankAccount as jest.Mock).mockResolvedValue({
        data: { id: 'account-1', type: 'us', identifier: '123456789', bridgeAccountId: 'ext-1', details: {} },
    })
    ;(createOfframp as jest.Mock).mockResolvedValue({
        error: 'raw API message',
        code: 'BANK_PAYOUT_AMOUNT_REFUSED',
        status: 422,
    })
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()

    expect(screen.getByTestId('claim-error')).toHaveTextContent('bank.guestErrors.amountNotPayable')
    expect(mockClaimLink).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('other-method'))
    expect(ctx.flowStep).toBeNull()
})

test('a guest claim of an amount banks cannot receive leads back to the claim methods; an outage keeps Retry', async () => {
    mockCreateGuestOfframp.mockResolvedValueOnce({ error: 'down', status: 502 })
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()
    expect(screen.getByTestId('claim-error')).toBeInTheDocument()
    expect(screen.queryByTestId('other-method')).not.toBeInTheDocument()

    mockCreateGuestOfframp.mockResolvedValueOnce({ error: 'raw', code: 'BANK_PAYOUT_AMOUNT_REFUSED', status: 422 })
    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })
    fireEvent.click(screen.getByTestId('other-method'))
    expect(ctx.flowStep).toBeNull()
})

test.each(['BANK_ACCOUNT_NOT_USABLE', 'BANK_PAYOUT_ACCOUNT_REFUSED'])(
    'a refused bank account (%s) leads back to the bank form, with nothing claimed',
    async (code) => {
        Object.assign(mockSignedIn, {
            claimType: 'user-bank-claim',
            user: { user: { userId: 'claimer-1', bridgeCustomerId: 'cust-claimer', fullName: 'Link Claimer' } },
            gateKind: 'ready',
        })
        ;(addBankAccount as jest.Mock).mockResolvedValue({
            data: { id: 'account-1', type: 'us', identifier: '123456789', bridgeAccountId: 'ext-1', details: {} },
        })
        ;(createOfframp as jest.Mock).mockResolvedValue({ error: 'raw API message', code, status: 422 })
        render(<BankFlowManager {...props} />)
        await reachConfirmAndClaim()

        expect(screen.getByTestId('claim-error')).toBeInTheDocument()
        expect(screen.queryByTestId('other-method')).not.toBeInTheDocument()
        expect(mockClaimLink).not.toHaveBeenCalled()
        await act(async () => {
            fireEvent.click(screen.getByTestId('add-account-again'))
        })
        expect(ctx.flowStep).toBe('bank-details-form')
    }
)

test('a guest whose bank account is refused can add another; an outage offers no such button', async () => {
    mockCreateGuestOfframp.mockResolvedValueOnce({ error: 'raw', code: 'BANK_PAYOUT_ACCOUNT_REFUSED', status: 422 })
    render(<BankFlowManager {...props} />)
    await reachConfirmAndClaim()
    expect(screen.getByTestId('add-account-again')).toBeInTheDocument()

    mockCreateGuestOfframp.mockResolvedValueOnce({ error: 'down', status: 502 })
    await act(async () => {
        fireEvent.click(screen.getByTestId('confirm-claim'))
    })
    expect(screen.getByTestId('claim-error')).toBeInTheDocument()
    expect(screen.queryByTestId('add-account-again')).not.toBeInTheDocument()
})
