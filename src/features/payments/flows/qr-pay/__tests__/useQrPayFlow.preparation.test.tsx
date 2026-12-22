/**
 * useQrPayFlowController — hook integration for the pre-Pay UserOp
 * preparation and the `qr_payment_stage` telemetry (TASK-22692).
 *
 * The flow controller, useSmartSpendPreparation, useSignSpendBundle and
 * useSignUserOp are REAL; the kernel client, live routing, Rain and the
 * Manteca API are faked at their boundaries. Contracts:
 *  1. mounting on a locked amount prepares the unsigned op once — no
 *     signature, no Rain draft, no completion call, no telemetry,
 *  2. Pay routes on the LIVE strategy, signs exactly once, reuses the
 *     candidate only for smart-only, and sends the attempt id with the request,
 *  3. the stage sequence is complete and ordered on success; failures,
 *     cancellations, pending and unknown outcomes are reported truthfully and
 *     never as success,
 *  4. open-amount QRs mint the attempt id BEFORE the amount init and take
 *     the full path.
 */
import React from 'react'
import posthog from 'posthog-js'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { IntlWrapper } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'

// Keep the real page selector and rate recovery UI; unrelated screens need no
// providers in this payment-controller integration test.
jest.mock('../views/QrPayFormView', () => ({ QrPayFormView: () => <div>Payment form</div> }))
jest.mock('../views/QrPayStatusView', () => ({ QrPayStatusView: () => <div>Payment status</div> }))
jest.mock('../views/QrPaySuccessView', () => ({ QrPaySuccessView: () => <div>Payment success</div> }))
// the flow reads GET /rewards to know whether a payback can come; these suites have none
jest.mock('@/features/rewards/v3/useRewards', () => ({ useRewards: () => ({ query: { data: undefined } }) }))
jest.mock('../views/QrPayKycGateView', () => ({ QrPayKycGateView: () => null }))
jest.mock('../views/QrPayProviderRejectionView', () => ({ QrPayProviderRejectionView: () => null }))
jest.mock('../views/QrPayBlockedView', () => ({ QrPayBlockedView: () => null }))
jest.mock('../views/QrPayProcessingView', () => ({ QrPayProcessingView: () => <div>Processing payment</div> }))

const ACCOUNT = '0xc97fffbf8768ca90cd62fae2e313b084fe13e553'
const PAYMASTER = '0x2a1c0c8d0c0f0c8d0c0f0c8d0c0f0c8d0c0f0c8d'
const SERVED_DEPOSIT = '0x49200bF84dC26349C86ce040019063FeCE88CB1c'
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), prefetch: jest.fn() }),
    usePathname: () => '/qr-pay',
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }))
jest.mock('@/assets/payment-apps', () => ({ MERCADO_PAGO: '/mp.png', PIX: '/pix.png' }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { userId: 'u1', username: 'tester' } },
        fetchUser: jest.fn(),
    }),
}))
// what the pay:PIX_BR route blocks (its own suite covers reading the route)
let mockPixBlock: 'paused' | 'residence' | null = null
jest.mock('@/features/pix/usePixPayBlock', () => ({ usePixPayBlock: () => mockPixBlock }))
const mockUseWallet = jest.fn()
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => mockUseWallet() }))
jest.mock('@/hooks/useRainCardOverview', () => ({
    useRainCardOverview: () => ({ overview: { cards: [], balance: { spendingPower: 0 } } }),
    RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview',
}))
jest.mock('@/hooks/wallet/useStaleSessionGuard', () => ({ useStaleSessionGuard: () => () => false }))
const mockLeaveToHome = jest.fn()
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn(), useReturnTo: () => mockLeaveToHome }))
jest.mock('@/hooks/usePointsCalculation', () => ({
    usePointsCalculation: () => ({ pointsData: null, pointsDivRef: { current: null } }),
}))
jest.mock('@/hooks/usePointsConfetti', () => ({ usePointsConfetti: jest.fn() }))
jest.mock('@/hooks/useAppReviewNudge', () => ({ useAppReviewNudge: jest.fn() }))
jest.mock('@/features/kill-switches/kill-switches-store', () => {
    const killSwitches = {
        disabledPaymentProviders: [] as string[],
        maintenanceBannerPaths: [],
        enableFullMaintenance: false,
        enableMaintenanceBanner: false,
    }
    return { getKillSwitches: () => killSwitches, subscribeKillSwitches: () => () => {} }
})
jest.mock('@/services/services.types', () => ({ PointsAction: { MANTECA_QR_PAYMENT: 'manteca_qr_payment' } }))
jest.mock('@/app/actions/currency', () => ({ getCurrencyPrice: jest.fn(async () => ({ sell: 1200, buy: 1250 })) }))
jest.mock('@/components/Global/DirectSendQR/utils', () => ({
    isPaymentProcessorQR: () => true,
    EQrType: { MERCADO_PAGO: 'MERCADO_PAGO', ARGENTINA_QR3: 'ARGENTINA_QR3', PIX: 'PIX' },
    NAME_BY_QR_TYPE: { MERCADO_PAGO: 'Mercado Pago', ARGENTINA_QR3: 'QR Interoperable', PIX: 'PIX' },
}))
jest.mock('@/features/payments/flows/qr-pay/useQrPayKycGate', () => {
    const { QrKycState } = jest.requireActual('@/constants/kyc.consts')
    return {
        useQrPayKycGate: () => ({
            kycGateState: QrKycState.PROCEED_TO_PAY,
            shouldBlockPay: false,
            qrKycUserMessage: null,
            qrKycActionKey: null,
            sumsubFlow: {},
        }),
    }
})
const mockCaptureNetworkTriagedFailure = jest.fn()
jest.mock('@/utils/network-triage', () => ({
    captureNetworkTriagedFailure: (...args: unknown[]) => mockCaptureNetworkTriagedFailure(...args),
    isNetworkLayerFailure: (error: unknown) => (error as Error)?.name === 'ConnectionTimeoutError',
}))
const mockMantecaApi = { initiateQrPayment: jest.fn(), completeQrPaymentWithSignedTx: jest.fn() }
jest.mock('@/services/manteca', () => ({ mantecaApi: mockMantecaApi }))

// ── the signing engine's boundaries (same set as useSignSpendBundle.test) ──
jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
    USER_OP_ENTRY_POINT: { address: '0x0000000071727De22E5E9d8BAf0edAc6f37da032', version: '0.7' },
}))
jest.mock('@/constants/rain.consts', () => ({
    rainCoordinatorAbi: [
        {
            type: 'function',
            name: 'withdrawAsset',
            inputs: [
                { name: 'proxy', type: 'address' },
                { name: 'token', type: 'address' },
                { name: 'amount', type: 'uint256' },
                { name: 'recipient', type: 'address' },
                { name: 'expiresAt', type: 'uint256' },
                { name: 'executorSalt', type: 'bytes32' },
                { name: 'executorSignature', type: 'bytes' },
                { name: 'adminSalts', type: 'bytes32[]' },
                { name: 'adminSignatures', type: 'bytes[]' },
                { name: 'directTransfer', type: 'bool' },
            ],
            outputs: [],
            stateMutability: 'nonpayable',
        },
    ],
}))
jest.mock('@/app/actions/clients', () => ({ peanutPublicClient: { tag: 'public' } }))
jest.mock('@/constants/session-key-sign.consts', () => ({ sessionKeySignEnabled: () => false }))
jest.mock('@/hooks/wallet/mixedEphemeralSign', () => ({ signMixedEphemeralSpend: jest.fn() }))
jest.mock('@/hooks/useZeroDev', () => ({ useZeroDev: () => ({ handleSendUserOpEncoded: jest.fn() }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContextOptional: () => undefined }))
const mockGrant = jest.fn()
jest.mock('@/hooks/wallet/useGrantSessionKey', () => ({ useGrantSessionKey: () => ({ grant: mockGrant }) }))
jest.mock('@/utils/rainWithdraw.utils', () => ({
    ...jest.requireActual('@/utils/rainWithdraw.utils'),
    buildRainWithdrawTypedData: jest.fn(() => ({})),
    // The real signer builds typed data from a full prep; the account's own signer is what is under test.
    signRainWithdrawAdmin: (account: { signTypedData: (data: unknown) => Promise<string> }) =>
        account.signTypedData({}),
}))
jest.mock('@/services/rain', () => ({ rainApi: { prepareWithdrawal: jest.fn(), cancelPreparation: jest.fn() } }))
jest.mock('@/hooks/wallet/spendPreflight', () => ({
    ...jest.requireActual('@/hooks/wallet/spendPreflight'),
    resolveSpendStrategy: jest.fn(),
    runCollateralSpendPreflight: jest.fn(),
}))
jest.mock('@/utils/webauthn.utils', () => ({
    ...jest.requireActual('@/utils/webauthn.utils'),
    capturePasskeySignFailure: jest.fn(),
}))
jest.mock('@/utils/webauthn-ceremony-telemetry', () => ({
    withCeremonyPurpose: (_purpose: string, fn: () => unknown) => fn(),
    withCeremonyFlow: (_flow: string, fn: () => unknown) => fn(),
}))

type FakeClient = ReturnType<typeof makeFakeClient>
function makeFakeClient() {
    return {
        account: {
            address: ACCOUNT,
            encodeCalls: jest.fn(async (calls: { data: string }[]) => calls[0].data),
            getNonce: jest.fn(async () => 7n),
            signUserOperation: jest.fn(async () => '0x51'),
            signTypedData: jest.fn(async () => '0xad'),
        },
        prepareUserOperation: jest.fn(async ({ callData }: { callData: string }) => ({
            sender: ACCOUNT,
            nonce: 7n,
            callData,
            callGasLimit: 1n,
            verificationGasLimit: 1n,
            preVerificationGas: 1n,
            maxFeePerGas: 0n,
            maxPriorityFeePerGas: 0n,
            paymaster: PAYMASTER,
            paymasterData: '0x01d0',
            paymasterVerificationGasLimit: 1n,
            paymasterPostOpGasLimit: 1n,
            factory: undefined,
            factoryData: undefined,
            signature: '0x57',
        })),
        paymaster: {
            getPaymasterData: jest.fn(async () => ({
                paymaster: PAYMASTER,
                paymasterData: '0xf00d',
                callGasLimit: 2n,
                verificationGasLimit: 2n,
                preVerificationGas: 2n,
                paymasterVerificationGasLimit: 2n,
                paymasterPostOpGasLimit: 2n,
            })),
        },
        paymasterContext: undefined,
    }
}
let fakeClient: FakeClient
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({
        getClientForChain: () => fakeClient,
        ensureClientForChain: async () => fakeClient,
        rebuildClientForChain: jest.fn(),
        getPatchedSudoValidator: jest.fn(),
    }),
}))

import { resolveSpendStrategy, runCollateralSpendPreflight } from '@/hooks/wallet/spendPreflight'
import { rainApi } from '@/services/rain'
import { LoadingStateContextProvider } from '@/context/loadingStates.context'
import { QrPayFlowProvider, useQrPayFlow } from '../QrPayFlowContext'
import { QrPayPage } from '../QrPayPage'
import { getCurrencyPrice } from '@/app/actions/currency'
import { convertDecimalAmount } from '@/lib/money'
import { ApiError } from '@/services/api-error'
import { SpendRecoveryQuoteReviewError } from '@/hooks/wallet/signSpendRetry'
import { CeremonyTimeoutError } from '@/utils/passkeyCeremony.utils'
import type { QrPayFlowSurface } from '../useQrPayFlow'

const mockResolveSpendStrategy = resolveSpendStrategy as jest.Mock
const mockPreflight = runCollateralSpendPreflight as jest.Mock
const mockPrepareWithdrawal = rainApi.prepareWithdrawal as jest.Mock
const mockCapture = posthog.capture as jest.Mock

const RAIN_PREP = {
    preparationId: 'prep-1',
    coordinatorAddress: '0xc0d5bd6307ec8c8da03e7502a00b8cba24eefc06',
    collateralProxy: '0x1111111111111111111111111111111111111111',
    adminAddress: ACCOUNT,
    chainId: '42161',
    tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    amount: '5000000',
    recipientAddress: ACCOUNT,
    directTransfer: false,
    adminSalt: `0x${'3'.repeat(64)}`,
    adminNonce: '1',
    executorSignature: '0x44',
    executorSalt: `0x${'5'.repeat(64)}`,
    expiresAt: 1234567890,
    mixedSpendContract: undefined,
}

function lockFixture(overrides: Record<string, unknown> = {}) {
    return {
        code: 'LOCK123',
        type: 'QR3_PAYMENT',
        companyId: 'c1',
        userId: 'u1',
        userNumberId: 'un1',
        userExternalId: 'ue1',
        paymentRecipientName: 'Test Merchant',
        paymentRecipientLegalId: 'legal1',
        paymentAssetAmount: '12000',
        paymentAsset: 'ARS',
        paymentPrice: '1200',
        paymentAgainstAmount: '10',
        paymentAgainst: 'USD',
        expireAt: new Date(Date.now() + 120_000).toISOString(),
        expiresInMs: 120_000,
        creationTime: new Date().toISOString(),
        depositAddress: SERVED_DEPOSIT,
        ...overrides,
    }
}

function paymentFixture(overrides: Record<string, unknown> = {}) {
    return {
        id: 'qp1',
        externalId: 'ext1',
        sessionId: 's1',
        status: 'COMPLETED',
        currentStage: 'done',
        stages: [],
        type: 'QR3_PAYMENT',
        details: {
            depositAddress: SERVED_DEPOSIT,
            paymentAsset: 'ARS',
            paymentAgainst: 'USD',
            paymentAgainstAmount: '10',
            paymentAssetAmount: '12000',
            paymentPrice: '1200',
            priceExpireAt: new Date(Date.now() + 120_000).toISOString(),
            merchant: { name: 'Test Merchant' },
        },
        ...overrides,
    }
}

let surface: QrPayFlowSurface | null = null
function Probe() {
    surface = useQrPayFlow()
    return null
}

function renderFlow(
    scan: { qrCode: string; timestamp: string | null; qrType: string | null } = {
        qrCode: 'mercadopago://pay?id=123',
        timestamp: '1',
        qrType: 'MERCADO_PAGO',
    },
    options: { strict?: boolean; page?: boolean } = {}
) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    const tree = () => (
        <IntlWrapper>
            <NuqsTestingAdapter>
                <QueryClientProvider client={queryClient}>
                    <LoadingStateContextProvider>
                        {options.page ? (
                            <QrPayPage {...scan} />
                        ) : (
                            <QrPayFlowProvider {...scan}>
                                <Probe />
                            </QrPayFlowProvider>
                        )}
                    </LoadingStateContextProvider>
                </QueryClientProvider>
            </NuqsTestingAdapter>
        </IntlWrapper>
    )
    const renderTree = () => (options.strict ? <React.StrictMode>{tree()}</React.StrictMode> : tree())
    const rendered = render(renderTree())
    return { ...rendered, refresh: () => rendered.rerender(renderTree()) }
}

async function waitForLockedForm() {
    await waitFor(() => {
        expect(surface?.paymentLock).not.toBeNull()
        expect(surface?.currencyAmount).toBeTruthy()
    })
}

async function waitForWarmup() {
    await waitFor(() => expect(fakeClient.prepareUserOperation).toHaveBeenCalledTimes(1))
}

async function pay() {
    await act(async () => {
        await surface!.payQR()
    })
}

const stages = () => mockCapture.mock.calls.filter(([event]) => event === 'qr_payment_stage').map(([, props]) => props)
const stageOutline = () => stages().map((s) => [s.stage, s.outcome ?? null])
const completionBody = () => mockMantecaApi.completeQrPaymentWithSignedTx.mock.calls[0][0]

function expectNoSuccessReported() {
    expect(stages().some((s) => s.stage === 'success_committed')).toBe(false)
    expect(stages().filter((s) => s.stage === 'attempt_finished')).toHaveLength(1)
    expect(stages().find((s) => s.stage === 'attempt_finished')?.outcome).not.toBe('success')
    expect(mockCapture).not.toHaveBeenCalledWith('card_withdraw_succeeded', expect.anything())
}

beforeEach(() => {
    mockPixBlock = null
    jest.clearAllMocks()
    surface = null
    fakeClient = makeFakeClient()
    mockUseWallet.mockReturnValue({ address: ACCOUNT, balance: 100_000_000n, spendableBalance: 100_000_000n })
    mockResolveSpendStrategy.mockResolvedValue({ strategy: 'smart-only', smartBalance: 100_000_000n })
    mockPreflight.mockImplementation(async ({ kernelClient }) => kernelClient)
    mockPrepareWithdrawal.mockResolvedValue(RAIN_PREP)
    mockMantecaApi.initiateQrPayment.mockResolvedValue(lockFixture())
    mockMantecaApi.completeQrPaymentWithSignedTx.mockResolvedValue(paymentFixture())
})

describe('warmup on a locked amount', () => {
    test('prepares the unsigned op once: no signature, no Rain draft, no completion, no telemetry', async () => {
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()

        expect(fakeClient.account.encodeCalls).toHaveBeenCalledTimes(1)
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
        expect(fakeClient.account.signTypedData).not.toHaveBeenCalled()
        expect(mockPrepareWithdrawal).not.toHaveBeenCalled()
        expect(mockGrant).not.toHaveBeenCalled()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        // only the scan's init — the warmup creates no Manteca synthetic
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        expect(stages()).toEqual([])
        expect(mockCapture).not.toHaveBeenCalledWith('card_withdraw_attempted', expect.anything())
        expect(surface?.view).toBe('FORM')
    })

    test('StrictMode replay does not prepare twice', async () => {
        renderFlow(undefined, { strict: true })
        await waitForLockedForm()
        await waitForWarmup()
        await act(async () => {})
        expect(fakeClient.prepareUserOperation).toHaveBeenCalledTimes(1)
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
    })

    test('a cached smart balance below the amount skips the warmup (candidate could never be smart-only)', async () => {
        mockUseWallet.mockReturnValue({ address: ACCOUNT, balance: 1_000_000n, spendableBalance: 100_000_000n })
        renderFlow()
        await waitForLockedForm()
        await act(async () => {})
        expect(fakeClient.prepareUserOperation).not.toHaveBeenCalled()
    })
})

describe('Pay on a locked amount', () => {
    test('smart-only: signs the warmed candidate once with a fresh sponsorship and reports every stage in order', async () => {
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(fakeClient.prepareUserOperation).toHaveBeenCalledTimes(1)
        expect(fakeClient.account.getNonce).toHaveBeenCalledTimes(1)
        expect(fakeClient.paymaster.getPaymasterData).toHaveBeenCalledTimes(1)
        expect(fakeClient.account.signUserOperation).toHaveBeenCalledTimes(1)
        expect(mockPrepareWithdrawal).not.toHaveBeenCalled()

        const body = completionBody()
        expect(body.kind).toBe('userOp')
        expect(body.paymentLockCode).toBe('LOCK123')
        expect(body.clientPaymentAttemptId).toMatch(UUID_V4)
        expect(body.signedUserOp).toMatchObject({ nonce: 7n, paymasterData: '0xf00d', signature: '0x51' })

        await waitFor(() => expect(surface?.isSuccess).toBe(true))
        expect(surface?.view).toBe('SUCCESS')

        expect(stageOutline()).toEqual([
            ['pay_clicked', null],
            ['lock_ready', 'success'],
            ['strategy_ready', null],
            ['preflight_ready', null],
            ['signing_preparation_ready', null],
            ['signature_ready', 'success'],
            ['request_sent', null],
            ['response_received', 'success'],
            ['success_committed', 'success'],
            ['attempt_finished', 'success'],
        ])
        const events = stages()
        expect(new Set(events.map((s) => s.client_payment_attempt_id))).toEqual(new Set([body.clientPaymentAttemptId]))
        expect(events.every((s) => s.schema_version === 1 && s.source === 'client' && s.qr_type === 'QR3')).toBe(true)
        const elapsed = events.map((s) => s.elapsed_ms as number)
        expect(elapsed.every((v, i) => i === 0 || v >= elapsed[i - 1])).toBe(true)
        expect(events.find((s) => s.stage === 'strategy_ready')).toMatchObject({ strategy: 'smart-only' })
        expect(events.find((s) => s.stage === 'attempt_finished')).toMatchObject({ strategy: 'smart-only' })
        expect(events.every((s) => s.provider === 'manteca')).toBe(true)
        expect(events.find((s) => s.stage === 'signing_preparation_ready')).toMatchObject({ preparation: 'reused' })
        // no payload leaks: none of the bounded events carries anything else
        for (const event of events) {
            expect(Object.keys(event).sort()).toEqual(
                expect.arrayContaining(['client_payment_attempt_id', 'elapsed_ms', 'schema_version', 'source', 'stage'])
            )
            expect(
                Object.keys(event).every((k) =>
                    [
                        'schema_version',
                        'client_payment_attempt_id',
                        'source',
                        'stage',
                        'elapsed_ms',
                        'qr_type',
                        'strategy',
                        'outcome',
                        'preparation',
                        // who serves it, so one event per stage covers every provider (TASK-24947 M5)
                        'provider',
                    ].includes(k)
                )
            ).toBe(true)
        }
        // the historical funnel event is untouched
        expect(mockCapture).toHaveBeenCalledWith('card_withdraw_succeeded', {
            strategy: 'smart-only',
            kind: 'QR_PAY',
            flow: 'sign-only',
        })
    })

    test('nonce moved since warmup: rebuilds the op and still signs exactly once', async () => {
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        fakeClient.account.getNonce.mockResolvedValue(8n)
        await pay()

        expect(fakeClient.prepareUserOperation).toHaveBeenCalledTimes(2)
        expect(fakeClient.account.signUserOperation).toHaveBeenCalledTimes(1)
        expect(stages().find((s) => s.stage === 'signing_preparation_ready')).toMatchObject({ preparation: 'fresh' })
        await waitFor(() => expect(surface?.isSuccess).toBe(true))
    })

    test('warmup failed: Pay takes the original path untouched', async () => {
        fakeClient.prepareUserOperation.mockRejectedValueOnce(new Error('paymaster: policy exhausted'))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(fakeClient.prepareUserOperation).toHaveBeenCalledTimes(2)
        expect(fakeClient.account.getNonce).not.toHaveBeenCalled()
        expect(fakeClient.account.signUserOperation).toHaveBeenCalledTimes(1)
        expect(stages().find((s) => s.stage === 'signing_preparation_ready')).toMatchObject({ preparation: 'fresh' })
        await waitFor(() => expect(surface?.isSuccess).toBe(true))
    })

    test('live routing picks mixed: the candidate is ignored and the Rain draft + batched op are built at Pay', async () => {
        mockResolveSpendStrategy.mockResolvedValue({ strategy: 'mixed', smartBalance: 5_000_000n })
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(mockPrepareWithdrawal).toHaveBeenCalledTimes(1)
        expect(fakeClient.account.signTypedData).toHaveBeenCalledTimes(1)
        // the smart-only candidate never enters the mixed path
        expect(fakeClient.account.getNonce).not.toHaveBeenCalled()
        expect(fakeClient.prepareUserOperation).toHaveBeenCalledTimes(2)
        expect(fakeClient.account.signUserOperation).toHaveBeenCalledTimes(1)
        expect(completionBody()).toMatchObject({ kind: 'userOp', rainPreparationId: 'prep-1' })
        expect(stages().find((s) => s.stage === 'strategy_ready')).toMatchObject({ strategy: 'mixed' })
        expect(stages().find((s) => s.stage === 'signing_preparation_ready')).toMatchObject({ preparation: 'fresh' })
        await waitFor(() => expect(surface?.isSuccess).toBe(true))
    })

    test('passkey dismissed: signing was reached, so signature_ready is cancelled; nothing sent, no success', async () => {
        fakeClient.account.signUserOperation.mockRejectedValue(new Error('User action is not allowed'))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        expect(stageOutline().slice(-3)).toEqual([
            ['signing_preparation_ready', null],
            ['signature_ready', 'cancelled'],
            ['attempt_finished', 'cancelled'],
        ])
        expect(stages().some((s) => s.stage === 'request_sent')).toBe(false)
        expectNoSuccessReported()
        expect(surface?.isSuccess).toBe(false)
        expect(surface?.errorMessage).toBeTruthy()
    })

    // Routing, balance reads and the collateral preflight run BEFORE any
    // signature. A failure there must not invent a reached signature stage:
    // only the stages that really happened, then one terminal outcome.
    describe('failures before signing started', () => {
        test('live routing fails (insufficient spendable): no strategy, no signature stage, one terminal failed', async () => {
            const { InsufficientSpendableError } = jest.requireActual('@/hooks/wallet/spendPreflight')
            mockResolveSpendStrategy.mockRejectedValue(new InsufficientSpendableError(0n, 10_000_000n))
            renderFlow()
            await waitForLockedForm()
            await waitForWarmup()
            await pay()

            expect(stageOutline()).toEqual([
                ['pay_clicked', null],
                ['lock_ready', 'success'],
                ['attempt_finished', 'failed'],
            ])
            expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
            expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
            expectNoSuccessReported()
            expect(surface?.isSuccess).toBe(false)
            expect(surface?.errorMessage).toBeTruthy()
        })

        test('collateral preflight fails (session-key grant refused): strategy reached, no preflight, no signature stage', async () => {
            const { SessionKeyGrantRequiredError } = jest.requireActual('@/hooks/wallet/spendPreflight')
            mockResolveSpendStrategy.mockResolvedValue({ strategy: 'collateral-only', smartBalance: 0n })
            mockPreflight.mockRejectedValue(new SessionKeyGrantRequiredError({ kind: 'cancelled' }))
            renderFlow()
            await waitForLockedForm()
            await waitForWarmup()
            await pay()

            expect(stageOutline()).toEqual([
                ['pay_clicked', null],
                ['lock_ready', 'success'],
                ['strategy_ready', null],
                ['attempt_finished', 'failed'],
            ])
            expect(stages().find((s) => s.stage === 'strategy_ready')).toMatchObject({ strategy: 'collateral-only' })
            expect(mockPrepareWithdrawal).not.toHaveBeenCalled()
            expect(fakeClient.account.signTypedData).not.toHaveBeenCalled()
            expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
            expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
            expectNoSuccessReported()
            expect(surface?.isSuccess).toBe(false)
            expect(surface?.errorMessage).toBeTruthy()
        })

        test('Rain draft fails after preflight (mixed): preflight reached, no signing preparation, no signature stage', async () => {
            mockResolveSpendStrategy.mockResolvedValue({ strategy: 'mixed', smartBalance: 5_000_000n })
            mockPrepareWithdrawal.mockRejectedValue(new Error('rain prepare unavailable'))
            renderFlow()
            await waitForLockedForm()
            await waitForWarmup()
            await pay()

            expect(stageOutline()).toEqual([
                ['pay_clicked', null],
                ['lock_ready', 'success'],
                ['strategy_ready', null],
                ['preflight_ready', null],
                ['attempt_finished', 'failed'],
            ])
            expect(fakeClient.account.signTypedData).not.toHaveBeenCalled()
            expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
            expectNoSuccessReported()
            expect(surface?.errorMessage).toBeTruthy()
        })

        test('the first ceremony fails after preparation (collateral-only admin signature): signature_ready failed', async () => {
            mockResolveSpendStrategy.mockResolvedValue({ strategy: 'collateral-only', smartBalance: 0n })
            mockPrepareWithdrawal.mockResolvedValue({ ...RAIN_PREP, directTransfer: true })
            fakeClient.account.signTypedData.mockRejectedValue(new Error('ceremony dismissed'))
            renderFlow()
            await waitForLockedForm()
            await waitForWarmup()
            await pay()

            expect(stageOutline()).toEqual([
                ['pay_clicked', null],
                ['lock_ready', 'success'],
                ['strategy_ready', null],
                ['preflight_ready', null],
                ['signing_preparation_ready', null],
                ['signature_ready', 'failed'],
                ['attempt_finished', 'failed'],
            ])
            expect(stages().find((s) => s.stage === 'signing_preparation_ready')).toMatchObject({
                preparation: 'fresh',
            })
            expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
            expectNoSuccessReported()
        })
    })

    test('a 200 with a non-terminal status is pending, not success', async () => {
        mockMantecaApi.completeQrPaymentWithSignedTx.mockResolvedValue(paymentFixture({ status: 'ACTIVE' }))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(stageOutline().slice(-2)).toEqual([
            ['response_received', 'success'],
            ['attempt_finished', 'pending'],
        ])
        expectNoSuccessReported()
        expect(surface?.isSuccess).toBe(false)
        expect(surface?.view).toBe('STATUS')
    })

    test('a 200 CANCELLED is cancelled', async () => {
        mockMantecaApi.completeQrPaymentWithSignedTx.mockResolvedValue(paymentFixture({ status: 'CANCELLED' }))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()
        expect(stageOutline().slice(-1)).toEqual([['attempt_finished', 'cancelled']])
        expectNoSuccessReported()
    })

    test('an unclassified submit error: the response is HTTP-failed, the attempt outcome is unknown', async () => {
        mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValue(new Error('boom'))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(stageOutline().slice(-3)).toEqual([
            ['request_sent', null],
            ['response_received', 'failed'],
            ['attempt_finished', 'unknown'],
        ])
        expectNoSuccessReported()
        expect(surface?.errorMessage).toBeTruthy()
    })

    test('a response-body timeout keeps status unknown and refreshes Activity without resubmitting', async () => {
        const { MutationResponseTimeoutError } = await import('@/utils/connection-timeout-error')
        mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValue(
            new MutationResponseTimeoutError(200, new Error('stalled'))
        )
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()
        expect(stageOutline().slice(-3)).toEqual([
            ['request_sent', null],
            ['response_received', 'unknown'],
            ['attempt_finished', 'unknown'],
        ])
        expectNoSuccessReported()
        expect(surface?.errorMessage).toBeTruthy()
        expect(mockCaptureNetworkTriagedFailure).not.toHaveBeenCalled()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1)
    })

    test('a deterministic rejection (nonce) is failed', async () => {
        mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValue(new Error('AA25 invalid account nonce'))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()
        expect(stageOutline().slice(-1)).toEqual([['attempt_finished', 'failed']])
        expectNoSuccessReported()
    })

    test('a refused card withdrawal signature is failed, names the reason and leaves Pay usable', async () => {
        mockResolveSpendStrategy.mockResolvedValue({ strategy: 'collateral-only', smartBalance: 0n })
        mockPrepareWithdrawal.mockResolvedValue({ ...RAIN_PREP, directTransfer: true })
        mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValueOnce(
            new ApiError('refused', { status: 400, code: 'WITHDRAWAL_SIGNATURE_REJECTED' })
        )
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(stageOutline().slice(-1)).toEqual([['attempt_finished', 'failed']])
        expectNoSuccessReported()
        expect(surface?.errorMessage).toBe('Card authorization failed. No money moved. Try again or contact support.')
        expect(surface?.isBlockingError).toBe(false)

        await pay()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(2)
        expect(surface?.isSuccess).toBe(true)
    })

    test('a transport failure after the request left: no response stage at all, outcome unknown', async () => {
        const timeout = new Error('timed out')
        timeout.name = 'ConnectionTimeoutError'
        mockMantecaApi.completeQrPaymentWithSignedTx.mockRejectedValue(timeout)
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(stageOutline().slice(-2)).toEqual([
            ['request_sent', null],
            ['attempt_finished', 'unknown'],
        ])
        expect(stages().some((s) => s.stage === 'response_received')).toBe(false)
        expectNoSuccessReported()
    })
})

describe('open-amount QR (no lock until Pay)', () => {
    test('nothing is warmed up; the attempt id is minted before the amount init and the full path signs once', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: '', paymentAgainstAmount: '0' }))
        renderFlow()
        await waitFor(() => expect(surface?.paymentLock).not.toBeNull())
        await act(async () => {
            surface!.handleCurrencyAmountChange('5000')
        })
        await waitFor(() => expect(surface?.currencyAmount).toBe('5000'))
        expect(fakeClient.prepareUserOperation).not.toHaveBeenCalled()

        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ paymentAgainstAmount: '4.17' }))
        await pay()

        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        expect(mockMantecaApi.initiateQrPayment.mock.calls[1][0]).toMatchObject({ amount: '5000' })
        // pay_clicked was captured before the amount init was requested
        const payClickedOrder =
            mockCapture.mock.invocationCallOrder[
                mockCapture.mock.calls.findIndex(([e, p]) => e === 'qr_payment_stage' && p.stage === 'pay_clicked')
            ]
        expect(payClickedOrder).toBeLessThan(mockMantecaApi.initiateQrPayment.mock.invocationCallOrder[1])

        expect(fakeClient.prepareUserOperation).toHaveBeenCalledTimes(1)
        expect(fakeClient.account.signUserOperation).toHaveBeenCalledTimes(1)
        expect(stageOutline().slice(0, 2)).toEqual([
            ['pay_clicked', null],
            ['lock_ready', 'success'],
        ])
        expect(stages().find((s) => s.stage === 'signing_preparation_ready')).toMatchObject({ preparation: 'fresh' })
        expect(completionBody().clientPaymentAttemptId).toBe(stages()[0].client_payment_attempt_id)
        await waitFor(() => expect(surface?.isSuccess).toBe(true))
    })

    test('a failed live price blocks pricing with a retry instead of hanging or using a cached rate', async () => {
        jest.mocked(getCurrencyPrice).mockRejectedValueOnce(new Error('FX rate unavailable from manteca (timeout)'))
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: '', paymentAgainstAmount: '0' }))
        renderFlow()

        await waitFor(() => expect(surface?.rateUnavailable).toBe(true))
        expect(surface?.currency).toBeUndefined()
        expect(getCurrencyPrice).toHaveBeenCalledTimes(1)

        act(() => surface?.retryRate())

        await waitFor(() => expect(surface?.currency).toBeDefined())
        expect(surface?.rateUnavailable).toBe(false)
        expect(getCurrencyPrice).toHaveBeenCalledTimes(2)
    })

    test('the full open-amount QR page shows Retry without a currency and reaches the form after recovery', async () => {
        jest.mocked(getCurrencyPrice).mockRejectedValueOnce(new Error('FX rate unavailable from manteca (timeout)'))
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: '', paymentAgainstAmount: '0' }))
        renderFlow(undefined, { page: true })

        const retry = await screen.findByRole('button', { name: /retry/i })
        expect(screen.getByRole('heading', { name: 'Exchange rate unavailable' })).toBeInTheDocument()
        expect(screen.queryByText('Payment form')).not.toBeInTheDocument()
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
        fireEvent.click(retry)

        await screen.findByText('Payment form')
        expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument()
        expect(getCurrencyPrice).toHaveBeenCalledTimes(2)
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
    })

    test('the amount init is refused: lock_ready failed, attempt failed, nothing signed', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: '', paymentAgainstAmount: '0' }))
        renderFlow()
        await waitFor(() => expect(surface?.paymentLock).not.toBeNull())
        await act(async () => {
            surface!.handleCurrencyAmountChange('5000')
        })
        await waitFor(() => expect(surface?.currencyAmount).toBe('5000'))

        mockMantecaApi.initiateQrPayment.mockRejectedValueOnce(new Error('init failed'))
        await pay()

        expect(stageOutline()).toEqual([
            ['pay_clicked', null],
            ['lock_ready', 'failed'],
            ['attempt_finished', 'failed'],
        ])
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
    })
})

describe('fund-origin refusal', () => {
    const refusal = (fundOrigin?: { allOperationsBlocked: boolean; canRequestLimitIncrease: boolean }) =>
        new ApiError('MANTECA_FUND_ORIGIN_REQUIRED', {
            status: 422,
            code: 'MANTECA_FUND_ORIGIN_REQUIRED',
            ...(fundOrigin ? { fundOrigin } : {}),
        })
    const { mantecaFundOriginRequired, providerRejected } = en.errors
    const uploadCopy = en.limits.increaseDrawer.allOperationsBlockedError

    test.each([
        [{ allOperationsBlocked: false, canRequestLimitIncrease: false }, mantecaFundOriginRequired, false],
        [{ allOperationsBlocked: true, canRequestLimitIncrease: false }, providerRejected, false],
        [{ allOperationsBlocked: true, canRequestLimitIncrease: true }, uploadCopy, true],
        // an answer without the metadata offers no upload it cannot promise
        [undefined, providerRejected, false],
    ])('at scan, %j', async (fundOrigin, copy, offersUpload) => {
        mockMantecaApi.initiateQrPayment.mockRejectedValue(refusal(fundOrigin))
        renderFlow()

        await waitFor(() => expect(surface?.errorInitiatingPayment).toBe(copy))
        expect(surface?.initErrorNeedsSupport).toBe(true)
        expect(surface?.fundOriginLimitIncrease?.canRequestLimitIncrease).toBe(offersUpload)
    })

    const payTypedAmount = async (fundOrigin?: Parameters<typeof refusal>[0]) => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: '', paymentAgainstAmount: '0' }))
        renderFlow()
        await waitFor(() => expect(surface?.paymentLock).not.toBeNull())
        await act(async () => surface!.handleCurrencyAmountChange('5000'))
        await waitFor(() => expect(surface?.currencyAmount).toBe('5000'))
        mockMantecaApi.initiateQrPayment.mockRejectedValueOnce(refusal(fundOrigin))
        await pay()
    }

    test('a refused typed amount keeps Pay open, and a smaller one clears the message and the upload offer', async () => {
        await payTypedAmount({ allOperationsBlocked: false, canRequestLimitIncrease: true })
        expect(surface?.errorMessage).toBe(mantecaFundOriginRequired)
        expect(surface?.isBlockingError).toBe(false)
        expect(surface?.fundOriginLimitIncrease).not.toBeNull()

        await act(async () => surface!.handleCurrencyAmountChange('1000'))
        expect(surface?.errorMessage).toBeNull()
        expect(surface?.fundOriginLimitIncrease).toBeNull()
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
    })

    test.each([
        [{ allOperationsBlocked: true, canRequestLimitIncrease: false }, providerRejected, false],
        [{ allOperationsBlocked: true, canRequestLimitIncrease: true }, uploadCopy, true],
        [undefined, providerRejected, false],
    ])('a refused account stops Pay for any typed amount, %j', async (fundOrigin, copy, offersUpload) => {
        await payTypedAmount(fundOrigin)
        expect(surface?.errorMessage).toBe(copy)
        expect(surface?.isBlockingError).toBe(true)
        expect(surface?.fundOriginLimitIncrease?.canRequestLimitIncrease).toBe(offersUpload)
    })
})

// TASK-22518: a same-tick double tap reaches payQR twice before the loading
// state renders. Only one attempt may run: one Rain draft, one signature, one
// completion. The latch is released once the attempt ends, so a retry works.
describe('single-flight Pay', () => {
    const payTwiceInOneTick = async () => {
        await act(async () => {
            await Promise.all([surface!.payQR(), surface!.payQR()])
        })
    }

    test('two taps in one tick on a locked amount: one Rain draft, one signature, one completion', async () => {
        mockResolveSpendStrategy.mockResolvedValue({ strategy: 'mixed', smartBalance: 5_000_000n })
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await payTwiceInOneTick()

        expect(mockPrepareWithdrawal).toHaveBeenCalledTimes(1)
        expect(fakeClient.account.signTypedData).toHaveBeenCalledTimes(1)
        expect(fakeClient.account.signUserOperation).toHaveBeenCalledTimes(1)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1)
        expect(stages().filter((s) => s.stage === 'pay_clicked')).toHaveLength(1)
        await waitFor(() => expect(surface?.isSuccess).toBe(true))
    })

    test('two taps in one tick on an open amount: one amount init, one signature, one completion', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: '', paymentAgainstAmount: '0' }))
        renderFlow()
        await waitFor(() => expect(surface?.paymentLock).not.toBeNull())
        await act(async () => {
            surface!.handleCurrencyAmountChange('5000')
        })
        await waitFor(() => expect(surface?.currencyAmount).toBe('5000'))

        mockMantecaApi.initiateQrPayment.mockResolvedValue(lockFixture({ paymentAgainstAmount: '4.17' }))
        await payTwiceInOneTick()

        // the scan's init plus ONE amount init
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        expect(fakeClient.account.signUserOperation).toHaveBeenCalledTimes(1)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(surface?.isSuccess).toBe(true))
    })

    test('the latch is released after a failure: the next tap runs a new attempt', async () => {
        mockResolveSpendStrategy.mockResolvedValue({ strategy: 'mixed', smartBalance: 5_000_000n })
        mockPrepareWithdrawal.mockRejectedValueOnce(new Error('rain prepare unavailable'))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()
        expect(surface?.isSuccess).toBe(false)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()

        await pay()
        expect(mockPrepareWithdrawal).toHaveBeenCalledTimes(2)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(surface?.isSuccess).toBe(true))
    })

    test('the latch is released after a dismissed passkey: the next tap signs again', async () => {
        fakeClient.account.signUserOperation.mockRejectedValueOnce(new Error('User action is not allowed'))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()
        expect(surface?.isSuccess).toBe(false)

        await pay()
        expect(fakeClient.account.signUserOperation).toHaveBeenCalledTimes(2)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(surface?.isSuccess).toBe(true))
    })

    test('the latch holds while a re-quote is in flight: a tap in that window never signs the old lock', async () => {
        fakeClient.account.signUserOperation.mockRejectedValueOnce(
            new SpendRecoveryQuoteReviewError(new Error('controller rotated'))
        )
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()

        let releaseRequote!: (lock: unknown) => void
        mockMantecaApi.initiateQrPayment.mockImplementationOnce(
            () => new Promise((resolve) => (releaseRequote = resolve))
        )
        // the closure a tap made before the re-quote state renders
        const payQR = surface!.payQR
        await act(async () => {
            const first = payQR()
            await waitFor(() => expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2))
            const second = payQR()
            releaseRequote(lockFixture({ code: 'LOCK456' }))
            await Promise.all([first, second])
        })

        expect(fakeClient.account.signUserOperation).toHaveBeenCalledTimes(1)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        await waitFor(() => expect(surface?.paymentLock?.code).toBe('LOCK456'))
    })
})

// A signSpend failure is not always a signing failure: routing, the Rain draft
// and the UserOp build all run before the passkey. Those must say nothing was
// charged and leave Pay enabled for a retry.
describe('honest Pay failure copy', () => {
    const copy = en.qrPay.errors

    test('the Rain draft fails before any signature: preparation copy, Pay stays enabled', async () => {
        mockResolveSpendStrategy.mockResolvedValue({ strategy: 'mixed', smartBalance: 5_000_000n })
        mockPrepareWithdrawal.mockRejectedValue(new Error('rain prepare unavailable'))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(surface?.errorMessage).toBe(copy.preparationFailed)
        expect(surface?.isBlockingError).toBe(false)
    })

    test('the passkey ceremony itself fails: signing copy, Pay stays enabled', async () => {
        mockResolveSpendStrategy.mockResolvedValue({ strategy: 'collateral-only', smartBalance: 0n })
        mockPrepareWithdrawal.mockResolvedValue({ ...RAIN_PREP, directTransfer: true })
        fakeClient.account.signTypedData.mockRejectedValue(new Error('ceremony dismissed'))
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(surface?.errorMessage).toBe(copy.signFailed)
        expect(surface?.isBlockingError).toBe(false)
    })

    test('another passkey request still open (iOS InvalidStateError): busy copy, Pay stays enabled', async () => {
        const busy = new Error('Another passkey request is already in progress')
        busy.name = 'InvalidStateError'
        fakeClient.account.signUserOperation.mockRejectedValue(busy)
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(surface?.errorMessage).toBe(copy.passkeyBusy)
        expect(surface?.isBlockingError).toBe(false)
        // still reported, so the busy rate stays visible after the fix ships
        expect(mockCaptureNetworkTriagedFailure).toHaveBeenCalledWith(busy, {
            tags: expect.objectContaining({ qr_pay_step: 'sign', qr_pay_failure: 'passkey_busy' }),
        })
    })

    test('unconfirmed Android passkey cleanup: still-open copy, Pay stays enabled for the next try', async () => {
        const cleanup = new Error('Passkey cleanup is unconfirmed; native still holds the previous request')
        cleanup.name = 'PasskeyCleanupPendingError'
        fakeClient.account.signUserOperation.mockRejectedValue(cleanup)
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(surface?.errorMessage).toBe(copy.passkeyStillOpen)
        expect(surface?.isBlockingError).toBe(false)
        expect(mockCaptureNetworkTriagedFailure).toHaveBeenCalledWith(cleanup, {
            tags: expect.objectContaining({ qr_pay_step: 'sign', qr_pay_failure: 'passkey_cleanup_pending' }),
        })
    })

    test('the passkey sheet never settles: "You weren\'t charged" copy, reported, and the next tap pays', async () => {
        const timeout = new CeremonyTimeoutError(180_000)
        fakeClient.account.signUserOperation.mockRejectedValueOnce(timeout)
        renderFlow()
        await waitForLockedForm()
        await waitForWarmup()
        await pay()

        expect(surface?.errorMessage).toBe(copy.signFailed)
        expect(surface?.errorMessage).toContain("You weren't charged")
        expect(surface?.isBlockingError).toBe(false)
        expect(mockCaptureNetworkTriagedFailure).toHaveBeenCalledWith(timeout, {
            tags: expect.objectContaining({ qr_pay_step: 'sign' }),
        })
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()

        await pay()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1)
    })
})

const PIX_PAYLOAD =
    '00020126580014BR.GOV.BCB.PIX0136123e4567-e12b-3456-7890-123456789abc5204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D'
describe('the pay route before a new Pix payment', () => {
    test.each(['PIX', 'MERCADO_PAGO'])(
        'a residence the pay route refuses stops the actual Pix payload before init even with type %s',
        async (qrType) => {
            mockPixBlock = 'residence'
            renderFlow({ qrCode: PIX_PAYLOAD, timestamp: 'blocked', qrType })
            await act(async () => {})
            expect(mockMantecaApi.initiateQrPayment).not.toHaveBeenCalled()
            expect(surface?.view).toBe('BRAZIL_PAUSED')
            expect(surface?.pixPayBlock).toBe('residence')
            expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
        }
    )
    test('a paused pay route stops a new Pix payment before init too', async () => {
        mockPixBlock = 'paused'
        renderFlow({ qrCode: PIX_PAYLOAD, timestamp: 'paused', qrType: 'PIX' })
        await act(async () => {})
        expect(mockMantecaApi.initiateQrPayment).not.toHaveBeenCalled()
        expect(surface?.view).toBe('BRAZIL_PAUSED')
        expect(surface?.pixPayBlock).toBe('paused')
    })
    test('an API residence refusal the route did not foresee shows the residence words, without retries', async () => {
        mockMantecaApi.initiateQrPayment.mockRejectedValue(
            Object.assign(new Error('PIX_RESIDENCE_NOT_SUPPORTED'), {
                code: 'PIX_RESIDENCE_NOT_SUPPORTED',
                status: 422,
            })
        )
        renderFlow({ qrCode: PIX_PAYLOAD, timestamp: 'api-refusal', qrType: 'PIX' })
        await waitFor(() => expect(surface?.view).toBe('BRAZIL_PAUSED'))
        expect(surface?.pixPayBlock).toBe('residence')
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
    })
    test('a pay route that turns refused cannot sign an already quoted new Pix payment', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValue(lockFixture({ type: 'PIX' }))
        const view = renderFlow({ qrCode: PIX_PAYLOAD, timestamp: 'hydrate', qrType: 'PIX' })
        await waitForLockedForm()
        await waitForWarmup()
        mockPixBlock = 'residence'
        view.refresh()
        await pay()
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
    })
    test('a submitted payment with an unknown outcome is not replaced by residence refusal', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValue(lockFixture({ type: 'PIX' }))
        let rejectRequest!: (error: Error) => void
        mockMantecaApi.completeQrPaymentWithSignedTx.mockImplementation(
            () =>
                new Promise((_, reject) => {
                    rejectRequest = reject
                })
        )
        const view = renderFlow({ qrCode: PIX_PAYLOAD, timestamp: 'unknown', qrType: 'PIX' })
        await waitForLockedForm()
        await waitForWarmup()
        let payment!: Promise<unknown>
        await act(async () => {
            payment = surface!.payQR()
        })
        await waitFor(() => expect(mockMantecaApi.completeQrPaymentWithSignedTx).toHaveBeenCalledTimes(1))
        mockPixBlock = 'residence'
        view.refresh()
        await act(async () => {
            rejectRequest(Object.assign(new Error('timed out'), { name: 'ConnectionTimeoutError' }))
            await payment
        })
        expect(surface?.errorInitiatingPayment).toBeNull()
        expect(surface?.errorMessage).toBeTruthy()
        expect(surface?.view).toBe('FORM')
        expect(stageOutline().slice(-1)).toEqual([['attempt_finished', 'unknown']])
    })
    test('payer rejection after amount entry exposes support and blocks signing', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: '', paymentAgainstAmount: '0' }))
        renderFlow()
        await waitFor(() => expect(surface?.paymentLock).not.toBeNull())
        await act(async () => {
            surface!.handleCurrencyAmountChange('5000')
        })
        mockMantecaApi.initiateQrPayment.mockRejectedValueOnce(
            Object.assign(new Error('PAYER_BLOCKED'), { code: 'PAYER_BLOCKED', status: 422 })
        )
        await pay()
        expect(surface?.view).toBe('INIT_ERROR')
        expect(surface?.initErrorNeedsSupport).toBe(true)
        expect(surface?.errorInitiatingPayment).toBe(en.qrPay.errors.payerBlocked)
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
    })
})

test('a refused fixed Pix init reports its bounded host without spending retries', async () => {
    const tlv = (tag: string, value: string) => `${tag}${String(value.length).padStart(2, '0')}${value}`
    const qrCode =
        tlv('00', '01') + tlv('26', tlv('00', 'br.gov.bcb.pix') + tlv('25', 'basspago.com/private-payment-token'))
    mockMantecaApi.initiateQrPayment.mockRejectedValue(
        Object.assign(new Error('PAYER_BLOCKED'), { code: 'PAYER_BLOCKED', status: 422 })
    )
    renderFlow({ qrCode, timestamp: 'host', qrType: 'PIX' })
    await waitFor(() => expect(surface?.view).toBe('INIT_ERROR'))
    expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
    expect(mockCapture).toHaveBeenCalledWith('pix_qr_init_result', {
        pix_qr_host: 'basspago',
        outcome: 'refused',
        provider: 'manteca',
    })
    expect(JSON.stringify(mockCapture.mock.calls)).not.toContain('private-payment-token')
})

// A whole-balance payment whose lock comes out above the balance (TASK-24621).
// The live balance and the lock's need arrive on the routing error.
describe('a lock above the balance', () => {
    const { InsufficientSpendableError } = jest.requireActual('@/hooks/wallet/spendPreflight')
    const BALANCE = 531_948_517n
    // ARS 638,338.50 at 1200 is 531.94875 USD; the form shows it floored to the cent.
    const TYPED = '638338.50'
    const SHOWN_USD = '531.94'
    const LOCKED = 531_948_750n

    async function typeOpenAmount() {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: '', paymentAgainstAmount: '0' }))
        const rendered = renderFlow()
        await waitFor(() => expect(surface?.currency).toBeDefined())
        await act(async () => {
            surface!.handleCurrencyAmountChange(TYPED)
            surface!.setAmount(SHOWN_USD)
        })
        await waitFor(() => expect(surface?.currencyAmount).toBe(TYPED))
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(
            lockFixture({ code: 'LOCK_TYPED', paymentAssetAmount: TYPED, paymentAgainstAmount: '531.94875000' })
        )
        return rendered
    }

    beforeEach(() => {
        mockUseWallet.mockReturnValue({ address: ACCOUNT, balance: BALANCE, spendableBalance: BALANCE })
    })
    afterEach(() => {
        jest.mocked(getCurrencyPrice).mockImplementation(async () => ({ sell: 1200, buy: 1250 }))
    })

    test('typed amount, quote gap: the largest amount that fits is shown, nothing is sent, the next tap pays it', async () => {
        await typeOpenAmount()
        mockResolveSpendStrategy.mockRejectedValueOnce(new InsufficientSpendableError(BALANCE, LOCKED))
        await pay()

        expect(surface?.currencyAmount).toBe('638338.22')
        expect(surface?.paymentLock?.code).toBe('')
        expect(surface?.amountInputRevision).toBe(1)
        expect(surface?.quoteUpdatedNotice).toBeNull()
        expect(surface?.errorMessage).toBeNull()
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        expect(stageOutline().slice(-1)).toEqual([['attempt_finished', 'failed']])

        // Only the next tap quotes and pays, and it pays the amount on screen.
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(
            lockFixture({ code: 'LOCK_FITTED', paymentAssetAmount: '638338.22', paymentAgainstAmount: '531.94851667' })
        )
        await pay()

        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(3)
        expect(mockMantecaApi.initiateQrPayment.mock.calls[2][0]).toMatchObject({ amount: '638338.22' })
        expect(completionBody().paymentLockCode).toBe('LOCK_FITTED')
        await waitFor(() => expect(surface?.isSuccess).toBe(true))
    })

    test('typed amount, quote gap: the form keeps the lock rate, so a lower fresh rate cannot block the lowered amount', async () => {
        await typeOpenAmount()
        // The lock priced the amount at 1199.9 (the form showed 1200), and the
        // display rate has since fallen to 1190: at 1190 the lowered amount
        // would read as 536.37 USD and the balance gate would block it again.
        mockMantecaApi.initiateQrPayment.mockReset()
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(
            lockFixture({
                code: 'LOCK_TYPED',
                paymentAssetAmount: TYPED,
                paymentAgainstAmount: '531.99308276',
                paymentPrice: '1199.9',
            })
        )
        jest.mocked(getCurrencyPrice).mockResolvedValue({ sell: 1190, buy: 1250 })
        let rejectRouting!: (error: unknown) => void
        mockResolveSpendStrategy.mockImplementationOnce(
            () =>
                new Promise((_, reject) => {
                    rejectRouting = reject
                })
        )
        let payment!: Promise<unknown>
        await act(async () => {
            payment = surface!.payQR()
        })
        // The typed amount's lock is on screen, as it is between the init and routing.
        await waitFor(() => expect(surface?.currency?.price).toBe(1199.9))
        await act(async () => {
            rejectRouting(new InsufficientSpendableError(BALANCE, 531_993_083n))
            await payment
        })

        expect(surface?.currencyAmount).toBe('638285.02')
        expect(surface?.paymentLock?.code).toBe('')
        await act(async () => {})
        expect(surface?.currency?.price).toBe(1199.9)
        // Converted the way the amount field converts it, the lowered amount passes the gate.
        const shownUsd = convertDecimalAmount(surface!.currencyAmount!, 1, surface!.currency!.price, 2)
        expect(shownUsd).toBe('531.94')
        await act(async () => {
            surface!.setAmount(shownUsd!)
        })
        expect(surface?.balanceErrorMessage).toBeNull()
        expect(surface?.isShortOfBalance).toBe(false)
    })

    test('typed amount, live balance below what the form showed: the wait copy stays until the balance is really short', async () => {
        const { refresh } = await typeOpenAmount()
        mockResolveSpendStrategy.mockRejectedValueOnce(new InsufficientSpendableError(500_000_000n, LOCKED))
        await pay()

        expect(surface?.errorMessage).toBe(en.errors.balanceSettling)
        expect(surface?.isBlockingError).toBe(false)
        expect(surface?.currencyAmount).toBe(TYPED)
        expect(surface?.amount).toBe(SHOWN_USD)
        expect(surface?.paymentLock?.code).toBe('')
        expect(surface?.amountInputRevision).toBe(0)
        expect(surface?.quoteUpdatedNotice).toBeNull()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()

        // The refreshed balance cannot cover the amount: no "try again", the field error says it.
        mockUseWallet.mockReturnValue({ address: ACCOUNT, balance: 500_000_000n, spendableBalance: 500_000_000n })
        refresh()
        await waitFor(() => expect(surface?.balanceErrorMessage).toBe(en.errors.notEnoughBalanceAddFunds))
        expect(surface?.isShortOfBalance).toBe(true)
        expect(surface?.errorMessage).toBeNull()
    })

    test('merchant-fixed amount: no re-quote and no lower amount; the field error says how much is missing', async () => {
        const { refresh } = renderFlow()
        await waitForLockedForm()
        mockResolveSpendStrategy.mockRejectedValueOnce(new InsufficientSpendableError(9_990_000n, 10_000_000n))
        await pay()

        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        expect(surface?.paymentLock?.code).toBe('LOCK123')
        expect(surface?.currencyAmount).toBe('12000')
        expect(surface?.amountInputRevision).toBe(0)
        expect(surface?.quoteUpdatedNotice).toBeNull()
        expect(surface?.errorMessage).toBe(en.errors.balanceSettling)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()

        mockUseWallet.mockReturnValue({ address: ACCOUNT, balance: 9_990_000n, spendableBalance: 9_990_000n })
        refresh()
        await waitFor(() =>
            expect(surface?.balanceErrorMessage).toBe('Your balance is $0.01 short. Add money to continue.')
        )
        expect(surface?.isShortOfBalance).toBe(true)
        expect(surface?.errorMessage).toBeNull()
    })

    // Add money is offered only where the balance is what refuses the amount (TASK-25444).
    test('typed amount over the cap and the balance: the cap error shows and Add money is not offered', async () => {
        await typeOpenAmount()
        await act(async () => {
            surface!.setAmount('2500')
        })
        expect(surface?.balanceErrorMessage).toBe(en.qrPay.errors.maxQrAmount.replace('{amount}', '2000'))
        expect(surface?.isShortOfBalance).toBe(false)

        await act(async () => {
            surface!.setAmount('600')
        })
        expect(surface?.balanceErrorMessage).toBe(en.errors.notEnoughBalanceAddFunds)
        expect(surface?.isShortOfBalance).toBe(true)
    })
})

// TASK-25467: a short balance adds the gap in place; funding re-reads the price and never pays
describe('add money in place', () => {
    const SHORT = 3_200_000n
    const wallet = (spendable: bigint, settled = true) => ({
        address: ACCOUNT,
        balance: spendable,
        spendableBalance: spendable,
        isSpendableBalanceSettled: settled,
    })
    let hidden = false
    let now = 1_000_000
    beforeAll(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    })
    beforeEach(() => {
        hidden = false
        now = Date.now()
        jest.spyOn(Date, 'now').mockImplementation(() => now)
        sessionStorage.clear()
        mockUseWallet.mockReturnValue(wallet(SHORT))
        // a queued lock another suite left unused must not answer this scan
        mockMantecaApi.initiateQrPayment.mockReset()
        mockMantecaApi.initiateQrPayment.mockResolvedValue(lockFixture())
    })
    afterEach(() => {
        jest.mocked(Date.now).mockRestore()
    })
    const awayFor = (ms: number) => {
        act(() => {
            hidden = true
            document.dispatchEvent(new Event('visibilitychange'))
        })
        now += ms
        act(() => {
            hidden = false
            document.dispatchEvent(new Event('visibilitychange'))
        })
    }

    test('a $10 lock with $3.20 spendable: short, and "Add $X" is the USD amount plus 1% less the balance', async () => {
        renderFlow()
        await waitForLockedForm()
        await waitFor(() => expect(surface?.isShortOfBalance).toBe(true))
        expect(surface?.balanceErrorMessage).toBeTruthy()
        expect(surface?.addMoney.gapUsd).toBe(6.9)
    })

    test('the 30 s Home redirect waits while the drawer is open, and still fires without it', async () => {
        renderFlow()
        await waitForLockedForm()
        await waitFor(() => expect(surface?.isShortOfBalance).toBe(true))
        act(() => surface!.addMoney.open())
        awayFor(60_000)
        expect(mockLeaveToHome).not.toHaveBeenCalled()

        cleanup()
        renderFlow()
        await waitForLockedForm()
        awayFor(60_000)
        expect(mockLeaveToHome).toHaveBeenCalledTimes(1)
    })

    test('funded with an expired lock: the price is quoted again and shown, and nothing is signed or sent', async () => {
        const { refresh } = renderFlow()
        await waitForLockedForm()
        await waitFor(() => expect(surface?.isShortOfBalance).toBe(true))
        act(() => surface!.addMoney.open())

        // the deposit lands after the lock ran out
        now += 200_000
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: 'LOCK_FRESH' }))
        mockUseWallet.mockReturnValue(wallet(10_100_000n))
        refresh()

        await waitFor(() => expect(surface?.paymentLock?.code).toBe('LOCK_FRESH'))
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(2)
        expect(surface?.quoteUpdatedNotice).toBe(en.qrPay.reviewUpdatedQuote)
        expect(surface?.isShortOfBalance).toBe(false)
        expect(surface?.balanceErrorMessage).toBeNull()
        expect(fakeClient.account.signUserOperation).not.toHaveBeenCalled()
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        expect(mockCapture).toHaveBeenCalledWith('qr_pay_add_money_came_back_funded', {
            in_drawer: true,
            method: null,
        })
    })

    test('funded with a live lock: its price holds, no new quote, and Pay waits for a tap', async () => {
        const { refresh } = renderFlow()
        await waitForLockedForm()
        await waitFor(() => expect(surface?.isShortOfBalance).toBe(true))
        act(() => surface!.addMoney.open())
        mockUseWallet.mockReturnValue(wallet(10_100_000n))
        refresh()
        await waitFor(() => expect(surface?.isShortOfBalance).toBe(false))
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
    })

    test('funded mid-refetch is not funded: no re-quote until the balance reads settle', async () => {
        const { refresh } = renderFlow()
        await waitForLockedForm()
        await waitFor(() => expect(surface?.isShortOfBalance).toBe(true))
        act(() => surface!.addMoney.open())
        now += 200_000
        mockUseWallet.mockReturnValue(wallet(10_100_000n, false))
        refresh()
        await act(async () => {})
        expect(mockMantecaApi.initiateQrPayment).toHaveBeenCalledTimes(1)
    })

    // human review on ui#4339: with no price yet the target reads $0, which must not count as funded
    test('back before the price loads: the price check waits for a price, then runs once funded', async () => {
        const first = renderFlow()
        await waitForLockedForm()
        await waitFor(() => expect(surface?.isShortOfBalance).toBe(true))
        act(() => surface!.addMoney.open())
        // a bank page: the flow unmounts
        first.unmount()

        // back, still short, and the scan has not answered yet
        let answer!: (lock: unknown) => void
        mockMantecaApi.initiateQrPayment.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
        const { refresh } = renderFlow()
        await act(async () => {})
        expect(surface?.paymentLock).toBeNull()
        await act(async () => answer(lockFixture()))
        await waitFor(() => expect(surface?.isShortOfBalance).toBe(true))

        // the deposit lands after the lock ran out: the price is quoted again
        now += 200_000
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: 'LOCK_FRESH' }))
        mockUseWallet.mockReturnValue(wallet(10_100_000n))
        refresh()
        await waitFor(() => expect(surface?.paymentLock?.code).toBe('LOCK_FRESH'))
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
    })

    // Chip on ui#4339: where session storage is blocked, funding on the same screen still re-reads the price
    test('storage blocked: funded on the same screen, an expired lock is still quoted again', async () => {
        const blocked = () => {
            throw new Error('SecurityError')
        }
        const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
        const get = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
        try {
            const { refresh } = renderFlow()
            await waitForLockedForm()
            await waitFor(() => expect(surface?.isShortOfBalance).toBe(true))
            act(() => surface!.addMoney.open())
            now += 200_000
            mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: 'LOCK_FRESH' }))
            mockUseWallet.mockReturnValue(wallet(10_100_000n))
            refresh()
            await waitFor(() => expect(surface?.paymentLock?.code).toBe('LOCK_FRESH'))
            expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
        } finally {
            set.mockRestore()
            get.mockRestore()
        }
    })

    test('open amount, funded: the rate is read again', async () => {
        mockMantecaApi.initiateQrPayment.mockResolvedValueOnce(lockFixture({ code: '', paymentAgainstAmount: '0' }))
        const { refresh } = renderFlow()
        await waitFor(() => expect(surface?.currency).toBeDefined())
        await act(async () => {
            surface!.handleCurrencyAmountChange('12000')
            surface!.setAmount('10')
        })
        await waitFor(() => expect(surface?.isShortOfBalance).toBe(true))
        const reads = jest.mocked(getCurrencyPrice).mock.calls.length
        act(() => surface!.addMoney.open())
        mockUseWallet.mockReturnValue(wallet(10_100_000n))
        refresh()
        await waitFor(() => expect(jest.mocked(getCurrencyPrice).mock.calls.length).toBe(reads + 1))
        expect(mockMantecaApi.completeQrPaymentWithSignedTx).not.toHaveBeenCalled()
    })
})
