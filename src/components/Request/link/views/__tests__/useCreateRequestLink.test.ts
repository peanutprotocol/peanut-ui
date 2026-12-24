/**
 * @jest-environment jsdom
 */
import { act, waitFor } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { renderHook } from '@testing-library/react'
import { type OnUrlUpdateFunction, withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import { createElement, type ReactNode } from 'react'

// nuqs needs its adapter above the hook; intl stays inside it
const NuqsAdapter = withNuqsTestingAdapter({ searchParams: '' })
const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(NuqsAdapter, null, createElement(IntlWrapper, null, children))
// The split-bill CTA opens `?bill=&merchant=` (buildSplitBillRequestUrl).
// A dedicated wrapper carries those into the hook via the same nuqs adapter.
const splitBillWrapper = ({ children }: { children: ReactNode }) =>
    createElement(
        withNuqsTestingAdapter({ searchParams: '?bill=50&merchant=Tigers%20%26%20Lions' }),
        null,
        createElement(IntlWrapper, null, children)
    )
// A split link at any state, with every url write recorded.
const splitWrapper = (searchParams: string, onUrlUpdate?: OnUrlUpdateFunction) => {
    const Adapter = withNuqsTestingAdapter({ searchParams, onUrlUpdate, hasMemory: true })
    const SplitWrapper = ({ children }: { children: ReactNode }) =>
        createElement(Adapter, null, createElement(IntlWrapper, null, children))
    return SplitWrapper
}
// A request asked in another currency arrives the same way: `?currency=EUR`.
const currencyWrapper = (searchParams: string) => {
    // built once: an adapter made per render is a new component type, and a
    // rerender would remount the hook under test
    const Adapter = withNuqsTestingAdapter({ searchParams })
    const CurrencyWrapper = ({ children }: { children: ReactNode }) =>
        createElement(Adapter, null, createElement(IntlWrapper, null, children))
    return CurrencyWrapper
}
import { ApiError } from '@/services/api-error'
import { startBillSplit } from '@/components/TransactionDetails/startBillSplit'
import { useCreateRequestLink } from '../useCreateRequestLink'

// units of the request currency per dollar
let mockExchangeRate = 0
const useExchangeRate = jest.fn()
jest.mock('@/hooks/useExchangeRate', () => ({
    useExchangeRate: (args: unknown) => {
        useExchangeRate(args)
        return { exchangeRate: mockExchangeRate }
    },
}))

const toastSuccess = jest.fn()
const toastError = jest.fn()
jest.mock('@/components/0_Bruddle/Toast', () => ({
    useToast: () => ({ success: toastSuccess, error: toastError }),
}))

jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({
        address: '0xrecipient',
        isConnected: true,
        spendableBalance: 100n,
        formattedSpendableBalance: '$100.00',
    }),
}))

let mockUserId = 'u1'
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: mockUserId, username: 'kush' }, accounts: [] } }),
}))

// another screen left ETH on Base in the shared selector: a request must not pick it up
jest.mock('@/context/tokenSelector.context', () => {
    const { createContext } = jest.requireActual('react')
    return {
        tokenSelectorContext: createContext({
            selectedChainID: '8453',
            setSelectedChainID: jest.fn(),
            selectedTokenAddress: '0x0000000000000000000000000000000000000000',
            setSelectedTokenAddress: jest.fn(),
            selectedTokenData: {
                chainId: '8453',
                address: '0x0000000000000000000000000000000000000000',
                decimals: 18,
                symbol: 'ETH',
                price: 2500,
            },
        }),
    }
})

const setLoadingState = jest.fn()
jest.mock('@/context/loadingStates.context', () => {
    const { createContext } = jest.requireActual('react')
    return { loadingStateContext: createContext({ setLoadingState: (...a: unknown[]) => setLoadingState(...a) }) }
})

const invalidateQueries = jest.fn()
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries }) }))

const apiCreate = jest.fn()
const apiUpdate = jest.fn()
const apiClose = jest.fn()
jest.mock('@/services/requests', () => ({
    requestsApi: {
        create: (...a: unknown[]) => apiCreate(...a),
        update: (...a: unknown[]) => apiUpdate(...a),
        close: (...a: unknown[]) => apiClose(...a),
    },
}))

const resolveCopy = jest.fn()
const cancelCopy = jest.fn()
jest.mock('@/utils/clipboard.utils', () => ({
    beginClipboardCopy: () => ({ resolve: resolveCopy, cancel: cancelCopy }),
}))

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
// identity debounce keeps the autosave path synchronous in tests; one test needs the real delay
let mockRealDebounce = false
jest.mock('@/hooks/useDebounce', () => {
    const actual = jest.requireActual('@/hooks/useDebounce')
    return {
        useDebounce: (value: unknown, delay: number) => {
            const debounced = actual.useDebounce(value, delay)
            return mockRealDebounce ? debounced : value
        },
    }
})
jest.mock('@/constants/harness.consts', () => ({
    ...jest.requireActual('@/constants/harness.consts'),
    HARNESS_ENABLED: false,
}))
jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: '0xusdc',
    PEANUT_WALLET_TOKEN_DECIMALS: 6,
    PEANUT_WALLET_TOKEN_SYMBOL: 'USDC',
}))
jest.mock('@/utils/general.utils', () => ({
    formatTokenAmount: (amount: string) => amount,
    getRequestLink: ({ uuid }: { uuid: string }) => `https://peanut.me/request/pay?id=${uuid}`,
}))
jest.mock('@/utils/url.utils', () => ({
    appBaseUrl: () => 'https://peanut.me',
    payLinkUrl: (path: string) => `https://peanut.me${path}`,
    shareableUrl: (path: string) => `https://peanut.me${path}`,
}))

// The bank opt-in default reads the payable account's sender policy, but only
// for an account the payer could actually be given — canShare(account, gate).
// Mock the deposit hook with per-corridor gates; the real `firstPayableCorridor`
// still picks the account.
let mockDepositAccountsEnabled = true
let mockDepositAccounts: Record<
    string,
    { status: string; currency?: string; matching: { sender: string }; instructions?: unknown } | undefined
> = {}
let mockDepositGates: Record<string, { kind: string }> = {}
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({
    useDepositAccountsEnabled: () => mockDepositAccountsEnabled,
}))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({
    useDepositAccounts: () => ({ accounts: mockDepositAccounts, gates: mockDepositGates }),
}))
const activeAccount = (sender: string, currency = 'EUR') => ({
    status: 'active',
    currency,
    matching: { sender },
    instructions: { railId: 'bridge.sepa_eu' },
})

describe('useCreateRequestLink', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        apiCreate.mockResolvedValue({ uuid: 'req-1' })
        apiClose.mockResolvedValue({ uuid: 'req-1' })
        resolveCopy.mockResolvedValue(true)
        mockExchangeRate = 0
        mockDepositAccountsEnabled = true
        mockDepositAccounts = {}
        mockDepositGates = new Proxy({}, { get: () => ({ kind: 'ready' }) }) as Record<string, { kind: string }>
    })

    describe('the bank opt-in default', () => {
        it('starts on when the payable account takes anyone', () => {
            mockDepositAccounts = { SEPA_EU: activeAccount('anyone') }
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            expect(result.current.bankInstructionsShared).toBe(true)
        })

        // hugo, QA 2026-09-24: on wherever it is offered; the toggle and the
        // payer's screen say who may pay instead
        it('starts on when only a business may pay, too', () => {
            mockDepositAccounts = { FASTER_PAYMENTS_GB: activeAccount('business-only') }
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            expect(result.current.bankInstructionsShared).toBe(true)
        })

        it('starts off when only the holder may pay', () => {
            mockDepositAccounts = { SEPA_EU: activeAccount('own-name-only') }
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            expect(result.current.bankInstructionsShared).toBe(false)
        })

        it('starts off when no account can receive the money', () => {
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            expect(result.current.bankInstructionsShared).toBe(false)
        })

        it('starts off when the payable account’s corridor gate is blocked', () => {
            mockDepositAccounts = { SEPA_EU: activeAccount('anyone') }
            mockDepositGates = { SEPA_EU: { kind: 'needs-identity' } }
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            expect(result.current.bankInstructionsShared).toBe(false)
        })

        it('reads the account the payer is given, in catalogue order', () => {
            mockDepositAccounts = {
                ACH_US: activeAccount('anyone'),
                SEPA_EU: activeAccount('own-name-only'),
            }
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            // SEPA_EU comes first in DEPOSIT_RAIL_ORDER, so the payer would be
            // given it, and nobody but its holder can pay it.
            expect(result.current.bankInstructionsShared).toBe(false)
        })

        it('lets the user turn the default off and does not re-enable it', () => {
            mockDepositAccounts = { SEPA_EU: activeAccount('anyone') }
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            expect(result.current.bankInstructionsShared).toBe(true)

            act(() => {
                result.current.setBankInstructionsShared(false)
            })
            expect(result.current.bankInstructionsShared).toBe(false)
        })
    })

    it('derives the profile pay link before a request exists', () => {
        const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
        expect(result.current.qrCodeLink).toBe('https://peanut.me/send/kush')

        act(() => {
            result.current.handleRequestAmountChange('5')
        })
        expect(result.current.qrCodeLink).toBe('https://peanut.me/kush/5USDC')
    })

    it('generateLink creates the request, stores the link, and toasts the copy result', async () => {
        const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
        act(() => {
            result.current.handleRequestAmountChange('5')
        })

        let link: string | undefined
        await act(async () => {
            link = await result.current.generateLink()
        })

        expect(apiCreate).toHaveBeenCalledWith(expect.objectContaining({ tokenAmount: '5', tokenSymbol: 'USDC' }))
        expect(link).toBe('https://peanut.me/request/pay?id=req-1')
        expect(result.current.generatedLink).toBe(link)
        expect(result.current.requestId).toBe('req-1')
        expect(result.current.qrCodeLink).toBe(link)
        expect(invalidateQueries).toHaveBeenCalled()
        expect(toastSuccess).toHaveBeenCalledTimes(1)
        expect(result.current.isCreatingLink).toBe(false)
    })

    it.each([
        ['three people', '?bill=30&amount=20', 'https://peanut.me/request/pay?id=req-1&share=10'],
        // one friend owes the whole request, so there is nothing to add
        ['two people', '?bill=30&amount=15', 'https://peanut.me/request/pay?id=req-1'],
        ['an amount that is no equal split', '?bill=30&amount=7', 'https://peanut.me/request/pay?id=req-1'],
    ])('a split link for %s tells each payer one share, never the whole request', async (_name, search, expected) => {
        const { result } = renderHook(() => useCreateRequestLink(), { wrapper: splitWrapper(search) })
        let link: string | undefined
        await act(async () => {
            link = await result.current.generateLink()
        })
        expect(link).toBe(expected)
    })

    // TASK-23850: a request is always Peanut wallet USDC on Arbitrum, whatever
    // token another screen left in the shared selector (here ETH on Base)
    it('always asks for USDC on Arbitrum, never the token left in the shared selector', async () => {
        const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
        act(() => {
            result.current.handleRequestAmountChange('5')
        })
        await act(async () => {
            await result.current.generateLink()
        })

        expect(apiCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                chainId: '42161',
                tokenAddress: '0xusdc',
                tokenSymbol: 'USDC',
                tokenDecimals: '6',
                tokenType: '1',
            })
        )
    })

    it('a failed create surfaces the error state, cancels the copy, and returns empty', async () => {
        apiCreate.mockRejectedValue(new Error('boom'))
        const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
        act(() => {
            result.current.handleRequestAmountChange('5')
        })

        let link: string | undefined
        await act(async () => {
            link = await result.current.generateLink()
        })

        expect(link).toBe('')
        expect(result.current.generatedLink).toBeNull()
        expect(result.current.errorState.showError).toBe(true)
        expect(cancelCopy).toHaveBeenCalled()
        expect(toastError).toHaveBeenCalled()
    })

    describe('the idempotency key', () => {
        const keyOfCall = (n: number) => (apiCreate.mock.calls[n][0] as { idempotencyKey?: string }).idempotencyKey

        it('sends a key, and a re-tap of the same form after a failure reuses it', async () => {
            apiCreate.mockRejectedValueOnce(new TypeError('Load failed'))
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            act(() => {
                result.current.handleRequestAmountChange('5')
            })

            await act(async () => {
                await result.current.generateLink()
            })
            await act(async () => {
                await result.current.generateLink()
            })

            expect(apiCreate).toHaveBeenCalledTimes(2)
            expect(keyOfCall(0)).toEqual(expect.any(String))
            expect(keyOfCall(0)!.length).toBeGreaterThan(8)
            expect(keyOfCall(1)).toBe(keyOfCall(0))
            expect(result.current.requestId).toBe('req-1')
        })

        it('makes a new key when the form changes after a failure', async () => {
            apiCreate.mockRejectedValueOnce(new TypeError('Load failed'))
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            act(() => {
                result.current.handleRequestAmountChange('5')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            act(() => {
                result.current.handleRequestAmountChange('6')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            expect(apiCreate.mock.calls[1][0]).toEqual(expect.objectContaining({ tokenAmount: '6' }))
            expect(keyOfCall(1)).not.toBe(keyOfCall(0))
        })

        // the API prices a non-USD request itself; a rate refresh is not an edit
        it('keeps the key of a non-USD request when only the rate moved', async () => {
            apiCreate.mockRejectedValueOnce(new TypeError('Load failed'))
            mockExchangeRate = 0.8
            const currencyAdapter = currencyWrapper('?currency=EUR')
            const { result, rerender } = renderHook(() => useCreateRequestLink(), { wrapper: currencyAdapter })
            act(() => {
                result.current.handleRequestAmountChange('100')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            mockExchangeRate = 0.79
            rerender()
            await act(async () => {
                await result.current.generateLink()
            })

            expect(apiCreate.mock.calls[0][0].tokenAmount).not.toBe(apiCreate.mock.calls[1][0].tokenAmount)
            expect(keyOfCall(1)).toBe(keyOfCall(0))
        })

        it('makes a new key when the comment changes after a failure', async () => {
            apiCreate.mockRejectedValueOnce(new TypeError('Load failed'))
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            act(() => {
                result.current.handleRequestAmountChange('5')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            act(() => {
                result.current.handleAttachmentOptionsChange({ message: 'dinner', fileUrl: '', rawFile: undefined })
            })
            await act(async () => {
                await result.current.generateLink()
            })

            expect(keyOfCall(1)).not.toBe(keyOfCall(0))
        })
    })

    /**
     * After creation the amount field is disabled, so a change that still
     * arrives is the input re-rendering its own value: a currency swap,
     * "100.50" shown as "100.5", a refreshed FX rate. Each used to clear the
     * request, bring the Create button back, and the next tap made a duplicate.
     */
    it.each([['5.0'], ['4.99'], [''], [undefined]])(
        'keeps the created request when the input reports %p afterwards',
        async (echo) => {
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            act(() => {
                result.current.handleRequestAmountChange('5')
            })
            await act(async () => {
                await result.current.generateLink()
            })
            expect(result.current.requestId).toBe('req-1')

            act(() => {
                result.current.handleRequestAmountChange(echo)
            })
            expect(result.current.requestId).toBe('req-1')
            expect(result.current.generatedLink).not.toBeNull()
            expect(result.current.requestAmount).toBe('5')
        }
    )

    it('still takes amount edits before a request exists', () => {
        const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
        act(() => {
            result.current.handleRequestAmountChange('5')
        })
        act(() => {
            result.current.handleRequestAmountChange('7')
        })
        expect(result.current.requestAmount).toBe('7')
    })

    // ui#3271 QA pass 2: this used to auto-call generateLink() the moment
    // `merchant` + `amount` were both present, skipping the create step where
    // BankInstructionsToggle lives — a split-bill request could never offer
    // bank-sharing. It must now behave exactly like any other prefilled
    // request: seed the form and wait for an explicit generateLink() call.
    it('does not auto-generate a split-bill request — it only prefills the form', () => {
        const { result } = renderHook(() => useCreateRequestLink(), { wrapper: splitBillWrapper })

        expect(result.current.tokenValue).toBe('25')
        expect(result.current.attachmentOptions.message).toBe('Bill split for Tigers & Lions')
        expect(result.current.requestId).toBeNull()
        expect(result.current.generatedLink).toBeNull()
        expect(apiCreate).not.toHaveBeenCalled()
    })

    it('autosaves attachment changes to an existing request', async () => {
        apiUpdate.mockResolvedValue({})
        const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
        act(() => {
            result.current.handleRequestAmountChange('5')
        })
        await act(async () => {
            await result.current.generateLink()
        })

        await act(async () => {
            result.current.handleAttachmentOptionsChange({ message: 'lunch', fileUrl: '', rawFile: undefined })
        })

        expect(apiUpdate).toHaveBeenCalledWith('req-1', expect.objectContaining({ reference: 'lunch' }))
        // The API refuses a changed amount or token on a request asked in a fiat
        // currency (409 REQUEST_AMOUNT_LOCKED). An update never carries any of them.
        const updateBody = apiUpdate.mock.calls[0][1]
        for (const locked of [
            'tokenAmount',
            'tokenSymbol',
            'tokenAddress',
            'tokenDecimals',
            'tokenType',
            'requestedAmount',
        ]) {
            expect(updateBody).not.toHaveProperty(locked)
        }
    })

    describe('the request currency', () => {
        it('asks in dollars by default and sends no currency, so an older API takes the same body', async () => {
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            expect(result.current.currency).toBe('USD')
            expect(useExchangeRate).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }))

            act(() => {
                result.current.handleRequestAmountChange('5')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            const body = apiCreate.mock.calls[0][0]
            expect(body.tokenAmount).toBe('5')
            expect(body).not.toHaveProperty('requestedAmount')
        })

        // The split-bill deep link names no currency and must stay a dollar request.
        it('keeps a split-bill deep link in dollars', () => {
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper: splitBillWrapper })
            expect(result.current.currency).toBe('USD')
            expect(result.current.requestAmount).toBe('25')
            expect(result.current.tokenValue).toBe('25')
        })

        it('reads the currency and the amount from the url', () => {
            mockExchangeRate = 0.8
            const { result } = renderHook(() => useCreateRequestLink(), {
                wrapper: currencyWrapper('?amount=100&currency=eur'),
            })

            expect(result.current.currency).toBe('EUR')
            expect(result.current.requestAmount).toBe('100')
            // 100 EUR at 0.8 EUR per dollar
            expect(result.current.tokenValue).toBe('125.00')
        })

        it('falls back to dollars for a currency the FX service does not quote', () => {
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper: currencyWrapper('?currency=PLN') })
            expect(result.current.currency).toBe('USD')
        })

        it('sends the asked amount and currency, with the dollar estimate as tokenAmount', async () => {
            mockExchangeRate = 0.8
            const { result } = renderHook(() => useCreateRequestLink(), {
                wrapper: currencyWrapper('?currency=EUR'),
            })
            act(() => {
                result.current.handleRequestAmountChange('100')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            expect(apiCreate).toHaveBeenCalledWith(
                expect.objectContaining({ tokenAmount: '125.00', requestedAmount: { amount: '100', currency: 'EUR' } })
            )
        })

        it('sends an amount the requester left as ".5" in the shape the API accepts', async () => {
            mockExchangeRate = 0.8
            apiCreate.mockResolvedValue({ uuid: 'req-1', currency: 'EUR', requestedAmount: '0.5' })
            const { result } = renderHook(() => useCreateRequestLink(), {
                wrapper: currencyWrapper('?currency=EUR'),
            })
            act(() => {
                result.current.handleRequestAmountChange('.5')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            expect(apiCreate.mock.calls[0][0].requestedAmount).toEqual({ amount: '0.5', currency: 'EUR' })
        })

        /**
         * The amount field builds its dollar side from the rate. A refetch that
         * fails mid-typing used to take that side away, and the field threw on
         * the next keystroke while it was showing dollars.
         */
        it('keeps the last good rate when a refetch fails', () => {
            mockExchangeRate = 0.8
            const { result, rerender } = renderHook(() => useCreateRequestLink(), {
                wrapper: currencyWrapper('?currency=EUR'),
            })
            expect(result.current.exchangeRate).toBe(0.8)

            mockExchangeRate = 0
            rerender()
            expect(result.current.exchangeRate).toBe(0.8)
        })

        it('rounds up when the requester typed dollars on a non-dollar request', () => {
            mockExchangeRate = 0.84975
            const { result } = renderHook(() => useCreateRequestLink(), {
                wrapper: currencyWrapper('?currency=EUR'),
            })
            act(() => {
                result.current.handleAmountInputChange({ primary: '42.48', secondary: '50', displayed: '50' })
            })
            expect(result.current.requestAmount).toBe('42.49')
        })

        // TASK-25632: COP has no minor unit, and the API refuses "12.34"
        it('rounds a dollar amount up to whole pesos when the currency changes to COP', async () => {
            mockExchangeRate = 4000
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper: splitWrapper('') })
            act(() => result.current.handleRequestAmountChange('12.34'))
            act(() => result.current.handleCurrencyChange('COP'))
            expect(result.current.requestAmount).toBe('13')

            await act(async () => {
                await result.current.generateLink()
            })
            expect(apiCreate.mock.calls[0][0].requestedAmount).toEqual({ amount: '13', currency: 'COP' })
        })

        it.each([
            ['?amount=12.34&currency=COP', '13'],
            ['?amount=12&currency=COP', '12'],
            ['?amount=12.34&currency=EUR', '12.34'],
        ])('a link with %s opens at %s', (search, amount) => {
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper: currencyWrapper(search) })
            expect(result.current.requestAmount).toBe(amount)
        })

        it('keeps the cents when the currency changes to one that has them', () => {
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper: splitWrapper('') })
            act(() => result.current.handleRequestAmountChange('12.34'))
            act(() => result.current.handleCurrencyChange('EUR'))
            expect(result.current.requestAmount).toBe('12.34')
        })

        it('sends no currency on an open-amount request', async () => {
            mockExchangeRate = 0.8
            const { result } = renderHook(() => useCreateRequestLink(), {
                wrapper: currencyWrapper('?currency=EUR'),
            })
            await act(async () => {
                await result.current.generateLink()
            })

            expect(apiCreate.mock.calls[0][0]).not.toHaveProperty('requestedAmount')
        })

        /**
         * With no rate there is no dollar estimate to send. An API deployed
         * before `requestedAmount` strips that field, and a body with no
         * `tokenAmount` then creates an OPEN-amount request.
         */
        it('does not create a non-dollar request before the rate has loaded', async () => {
            const { result } = renderHook(() => useCreateRequestLink(), {
                wrapper: currencyWrapper('?currency=EUR'),
            })
            act(() => {
                result.current.handleRequestAmountChange('100')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            expect(apiCreate).not.toHaveBeenCalled()
            expect(result.current.requestId).toBeNull()
            expect(result.current.errorState.showError).toBe(true)
        })

        /**
         * The older API does not refuse the field, it strips it, and answers
         * with a dollar request for the client's estimate.
         */
        it('closes and rejects a request the API created in dollars instead', async () => {
            mockExchangeRate = 0.8
            apiCreate.mockResolvedValue({ uuid: 'req-usd', tokenAmount: '125.00' })
            const { result } = renderHook(() => useCreateRequestLink(), {
                wrapper: currencyWrapper('?currency=EUR'),
            })
            act(() => {
                result.current.handleRequestAmountChange('100')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            expect(apiClose).toHaveBeenCalledWith('req-usd')
            expect(result.current.requestId).toBeNull()
            expect(result.current.generatedLink).toBeNull()
            expect(result.current.errorState.showError).toBe(true)
        })

        it('still fails the create when the close fails too', async () => {
            mockExchangeRate = 0.8
            apiClose.mockRejectedValue(new Error('nope'))
            const { result } = renderHook(() => useCreateRequestLink(), {
                wrapper: currencyWrapper('?currency=EUR'),
            })
            act(() => {
                result.current.handleRequestAmountChange('100')
            })
            await act(async () => {
                await result.current.generateLink()
            })

            expect(result.current.requestId).toBeNull()
            expect(result.current.errorState.showError).toBe(true)
        })

        describe('a create the API refuses', () => {
            const createInEur = async (error: unknown) => {
                mockExchangeRate = 0.8
                apiCreate.mockRejectedValue(error)
                const { result } = renderHook(() => useCreateRequestLink(), {
                    wrapper: currencyWrapper('?currency=EUR'),
                })
                act(() => {
                    result.current.handleRequestAmountChange('100')
                })
                await act(async () => {
                    await result.current.generateLink()
                })
                return result.current.errorState.errorMessage
            }
            const apiError = (status: number, code?: string) => new ApiError('refused', { status, code })

            it.each(['FX_UNAVAILABLE', 'UNSUPPORTED_REQUEST_CURRENCY'])('says there is no rate on %s', async (code) => {
                expect(await createInEur(apiError(code === 'FX_UNAVAILABLE' ? 503 : 400, code))).toMatch(/no EUR rate/)
            })

            it('says the amount is not valid on INVALID_REQUESTED_AMOUNT', async () => {
                expect(await createInEur(apiError(400, 'INVALID_REQUESTED_AMOUNT'))).toMatch(/not valid in EUR/)
            })

            // An API that predates the field refuses the unknown property: a 400 with no code.
            it('says the currency is not available yet on an API without the field', async () => {
                expect(await createInEur(apiError(400))).toMatch(/Requests in EUR are not available yet/)
            })

            it('keeps the generic message for anything else', async () => {
                expect(await createInEur(new Error('boom'))).toBe('Failed to create link')
            })
        })

        it('changes the currency until the request exists, then locks it', async () => {
            mockExchangeRate = 0.8
            apiCreate.mockResolvedValue({ uuid: 'req-1', currency: 'EUR', requestedAmount: '100' })
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })

            act(() => {
                result.current.handleCurrencyChange('EUR')
            })
            expect(result.current.currency).toBe('EUR')

            act(() => {
                result.current.handleRequestAmountChange('100')
            })
            await act(async () => {
                await result.current.generateLink()
            })
            act(() => {
                result.current.handleCurrencyChange('GBP')
            })
            expect(result.current.currency).toBe('EUR')
        })

        it('lists the currencies of the requester’s active accounts first, once each', () => {
            mockDepositAccounts = {
                SEPA_EU: activeAccount('anyone', 'eur'),
                ACH_US: activeAccount('anyone', 'USD'),
                SPEI_MX: { ...activeAccount('anyone', 'MXN'), status: 'revoked' },
            }
            const { result } = renderHook(() => useCreateRequestLink(), { wrapper })
            expect(result.current.accountCurrencies).toEqual(['EUR', 'USD'])
        })
    })

    // TASK-25900: "Split this bill" opens at equal shares. The requester
    // already paid, so the request is the shares of everyone else.
    describe('the split-bill deep link', () => {
        const open = (search: string, onUrlUpdate?: OnUrlUpdateFunction) =>
            renderHook(() => useCreateRequestLink(), { wrapper: splitWrapper(search, onUrlUpdate) }).result
        const lastUrl = (onUrlUpdate: jest.Mock) => onUrlUpdate.mock.lastCall?.[0].queryString

        it('opens at half the bill, the 2 people stop', () => {
            const result = open('?bill=30&merchant=Corner%20Cafe')
            expect(result.current.requestAmount).toBe('15')
            expect(result.current.split).toMatchObject({
                people: 2,
                billCents: 3000,
                amountCents: 1500,
                shareCents: 1500,
            })
            expect(result.current.split?.stops.map((stop) => stop.people)).toEqual([2, 3, 4, 5])
            expect(result.current.attachmentOptions.message).toBe('Bill split for Corner Cafe')
        })

        // TASK-26213: the link of a QR payment names nobody, so the name comes from session storage
        describe('the payee a QR payment leaves outside the link', () => {
            const splitQr = (payeeName: string) =>
                startBillSplit('u1', { kind: 'QR_PAY', amount: 30, payeeName }).replace('/request', '')
            const comment = (search: string) => open(search).current.attachmentOptions.message

            beforeEach(() => window.sessionStorage.clear())
            afterEach(() => {
                mockUserId = 'u1'
            })

            it('fills the comment once: a reload of the same link opens it empty', () => {
                const link = splitQr('Jane Doe')
                expect(link).not.toContain('Jane')
                expect(comment(link)).toBe('Bill split for Jane Doe')
                expect(window.sessionStorage).toHaveLength(0)
                expect(comment(link)).toBe('')
            })

            it('belongs to its own split', () => {
                splitQr('Jane Doe')
                expect(comment('?bill=30')).toBe('')
                splitQr('Jane Doe')
                expect(comment('?bill=30&payee=other')).toBe('')
            })

            it('is not read by another account', () => {
                const link = splitQr('Jane Doe')
                mockUserId = 'u2'
                expect(comment(link)).toBe('')
            })
        })

        describe('a comment deleted from a split', () => {
            const cleared = { message: '', fileUrl: '', rawFile: undefined }

            beforeEach(() => {
                window.sessionStorage.clear()
                apiUpdate.mockResolvedValue({})
            })
            afterEach(() => {
                mockRealDebounce = false
                jest.useRealTimers()
            })

            it('does not come back when the request is created before the autosave delay ends', async () => {
                jest.useFakeTimers()
                mockRealDebounce = true
                const result = open('?bill=30&merchant=Corner%20Cafe')
                act(() => result.current.handleAttachmentOptionsChange(cleared))
                await act(async () => {
                    await result.current.generateLink()
                })
                expect(result.current.requestId).toBe('req-1')
                await act(async () => {
                    jest.advanceTimersByTime(2000)
                })

                expect(apiCreate.mock.lastCall?.[0].reference).toBeUndefined()
                expect(apiUpdate).not.toHaveBeenCalled()
            })

            it('is deleted on the request too when it was created with it', async () => {
                const result = open('?bill=30&merchant=Corner%20Cafe')
                await act(async () => {
                    await result.current.generateLink()
                })
                await act(async () => result.current.handleAttachmentOptionsChange(cleared))

                expect(apiUpdate).toHaveBeenCalledWith('req-1', expect.objectContaining({ reference: '' }))
            })
        })

        it('names the group whose share the amount is, and none between stops', async () => {
            const onUrlUpdate = jest.fn()
            const result = open('?bill=30', onUrlUpdate)
            act(() => result.current.handleRequestAmountChange('20'))
            expect(result.current.split).toMatchObject({ people: 3, shareCents: 1000 })
            await waitFor(() => expect(lastUrl(onUrlUpdate)).toBe('?bill=30&amount=20'))

            act(() => result.current.handleRequestAmountChange('12'))
            expect(result.current.split).toMatchObject({ people: null, shareCents: null, amountCents: 1200 })
            await waitFor(() => expect(lastUrl(onUrlUpdate)).toBe('?bill=30&amount=12'))
        })

        it('the field reporting its opening amount writes no url', async () => {
            const onUrlUpdate = jest.fn()
            const result = open('?bill=30', onUrlUpdate)
            await act(async () => result.current.handleRequestAmountChange('15'))
            expect(onUrlUpdate).not.toHaveBeenCalled()
        })

        it('a request that is no split keeps its amount out of the url', async () => {
            const onUrlUpdate = jest.fn()
            const result = open('', onUrlUpdate)
            await act(async () => result.current.handleRequestAmountChange('15'))
            expect(onUrlUpdate).not.toHaveBeenCalled()
        })

        it.each([
            ['20', '20', 3],
            ['12', '12', null],
            ['12.5', '12.50', null],
            ['1200', '1200', null],
            ['0', '', null],
            ['abc', '', null],
        ])('a reload with amount=%s shows %s', (amount, shown, people) => {
            const result = open(`?bill=30&amount=${amount}`)
            expect(result.current.requestAmount).toBe(shown)
            expect(result.current.split?.people).toBe(people)
        })

        it('rounds a share down to the cent', () => {
            const result = open('?bill=10&amount=6.66')
            expect(result.current.split).toMatchObject({ people: 3, shareCents: 333 })
        })

        // a refused paste empties the field without typing
        it('names no group over an empty amount', () => {
            const result = open('?bill=30')
            act(() => result.current.handleRequestAmountChange(''))
            expect(result.current.split).toMatchObject({ people: null, amountCents: 0 })
        })

        it.each(['0.01', '0', 'abc'])('offers no split for bill=%s', (bill) => {
            const result = open(`?bill=${bill}`)
            expect(result.current.split).toBeNull()
            expect(result.current.requestAmount).toBe('')
        })

        // the bill is in dollars: the same number would ask for another amount
        it.each(['?bill=30&currency=EUR', '?bill=30&amount=20&currency=EUR'])('leaves no dollars in %s', (search) => {
            mockExchangeRate = 0.8
            const result = open(search)
            expect(result.current.split).toBeNull()
            expect(result.current.requestAmount).toBe('')
        })

        it.each(['?bill=30', '?bill=30&amount=12'])('a currency switch ends the split of %s', async (search) => {
            mockExchangeRate = 0.8
            const onUrlUpdate = jest.fn()
            const result = open(search, onUrlUpdate)
            act(() => result.current.handleCurrencyChange('USD'))
            expect(result.current.split).not.toBeNull()

            act(() => result.current.handleCurrencyChange('EUR'))
            expect(result.current.currency).toBe('EUR')
            expect(result.current.split).toBeNull()
            expect(result.current.requestAmount).toBe('')
            await waitFor(() => expect(lastUrl(onUrlUpdate)).toBe('?currency=EUR'))
        })

        it('changes neither the amount nor the currency while the create is in flight', async () => {
            let answer: (value: unknown) => void = () => {}
            apiCreate.mockReturnValue(new Promise((resolve) => (answer = resolve)))
            const result = open('?bill=30')
            let created: Promise<unknown> = Promise.resolve()
            act(() => {
                created = result.current.generateLink()
            })
            expect(result.current.isCreatingLink).toBe(true)
            act(() => {
                result.current.handleRequestAmountChange('20')
                result.current.handleCurrencyChange('EUR')
            })
            expect(result.current.requestAmount).toBe('15')
            expect(result.current.currency).toBe('USD')
            await act(async () => {
                answer({ uuid: 'req-1' })
                await created
            })
        })

        it('creates the request for the friends’ shares', async () => {
            const result = open('?bill=30&amount=20')
            await act(async () => {
                await result.current.generateLink()
            })
            expect(apiCreate).toHaveBeenCalledWith(expect.objectContaining({ tokenAmount: '20' }))
        })

        it('creates an open request at the left end of the slider', async () => {
            const result = open('?bill=30')
            act(() => result.current.handleRequestAmountChange('0'))
            await act(async () => {
                await result.current.generateLink()
            })
            expect(apiCreate.mock.calls[0][0].tokenAmount).toBeUndefined()
        })
    })
})
