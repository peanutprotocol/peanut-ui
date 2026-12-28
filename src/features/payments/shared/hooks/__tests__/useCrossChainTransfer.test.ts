/**
 * The hook exposes Rhino's quote verbatim. Regression net for the phantom fee:
 * the bridge path used to set `feeUsd + gasFeeUsd` (double count) and the SDA
 * preview went to the public quote (no depositor/recipient), which priced a fee
 * our account never pays.
 *
 * Also: the bridge path (destination token outside USDC/USDT) must name its
 * charge on POST /rhino/bridge/quote and /rhino/bridge/commit — that is what
 * makes the API bind the charge to its destination
 * (peanut-api-ts #1497 gates the quote only when contextId is present).
 * claim-xchain has no charge and must NOT send one, or the gate refuses it
 * with 403.
 */
import { renderHook, act } from '@testing-library/react'

const mockPreviewSdaTransfer = jest.fn()
const mockProvisionSdaTransfer = jest.fn()
jest.mock('@/services/rhino-sda', () => ({
    previewSdaTransfer: (...args: unknown[]) => mockPreviewSdaTransfer(...args),
    provisionSdaTransfer: (...args: unknown[]) => mockProvisionSdaTransfer(...args),
}))

const mockGetBridgeQuote = jest.fn()
const mockCommitBridgeQuote = jest.fn()
jest.mock('@/services/rhino-bridge', () => ({
    getBridgeQuote: (...args: unknown[]) => mockGetBridgeQuote(...args),
    commitBridgeQuote: (...args: unknown[]) => mockCommitBridgeQuote(...args),
    getBridgeStatus: jest.fn(),
    isQuoteNearExpiry: (expiresAt: string) => Date.now() + 15_000 >= new Date(expiresAt).getTime(),
    quoteAmounts: (q: { payAmount?: string; amountIn?: string; receiveAmount?: string; amountOut?: string }) => ({
        payAmount: q.payAmount ?? q.amountIn ?? '',
        receiveAmount: q.receiveAmount ?? q.amountOut ?? '',
    }),
}))

jest.mock('@/hooks/useFriendlyError', () => ({
    useFriendlyError: () => (e: unknown) => (e instanceof Error ? e.message : String(e)),
}))
jest.mock('@/constants/rhino.consts', () => ({
    chainIdToRhinoName: (chainId: string) =>
        ({
            '42161': 'ARBITRUM',
            '8453': 'BASE',
            '1': 'ETHEREUM',
            '10': 'OPTIMISM',
            '56': 'BINANCE',
            '43114': 'AVALANCHE',
            solana: 'SOLANA',
        })[chainId],
}))
jest.mock('@/utils/general.utils', () => ({
    areEvmAddressesEqual: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
}))
jest.mock('@/utils/token.utils', () => ({
    ...jest.requireActual('@/utils/token.utils'),
    getTokenSymbol: (address: string) =>
        ({
            '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42': 'EURC',
            '0x1abaea1f7c830bd89acc67ec4af516284b1bc33c': 'EURC',
            '0xdcb612005417dc906ff72c87df732e5a90d49e11': 'EURC',
            '0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34': 'USDe',
        })[address.toLowerCase()] ?? (address.startsWith('0xaf88') ? 'USDC' : 'ETH'),
}))
jest.mock('@/utils/peanut-claim.utils', () => ({ prepareRequestLinkFulfillmentTransaction: jest.fn() }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/interfaces/peanut-sdk-types', () => ({ EPeanutLinkType: { erc20: 1 } }))

import { decodeFunctionData, erc20Abi, parseUnits } from 'viem'
import { peanutTokenDetails } from '@/constants/token-registry.consts'
import { useCrossChainTransfer } from '../useCrossChainTransfer'

const USDC_ARB = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const KERNEL = '0x2222222222222222222222222222222222222222'
const RECIPIENT = '0x1111111111111111111111111111111111111111'

const quote = (feeUsd: number) => ({
    payAmount: (10 + feeUsd).toFixed(6),
    payAmountUsd: 10 + feeUsd,
    receiveAmount: '10',
    receiveAmountUsd: 10,
    feeUsd,
    fees: { gasUsd: feeUsd, sourceGasUsd: 0, platformUsd: 0, percentageUsd: 0 },
    quoteId: 'q-1',
    expiresAt: '2099-01-01T00:00:00.000Z',
})

const source = {
    address: KERNEL as `0x${string}`,
    tokenAddress: USDC_ARB as `0x${string}`,
    chainId: '42161',
    tokenAmount: '10',
}

describe('useCrossChainTransfer — feeUsd is the quote, verbatim', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockProvisionSdaTransfer.mockResolvedValue({
            sdaAddress: '0x3333333333333333333333333333333333333333',
            depositChain: 'ARBITRUM',
            destinationChain: 'BASE',
            destinationAddress: RECIPIENT,
            tokenOut: 'USDC',
            minDepositLimitUsd: 0.5,
            maxDepositLimitUsd: 10000,
        })
        mockCommitBridgeQuote.mockResolvedValue({
            commitmentId: 'ab',
            calldata: { to: '', data: '', value: '' },
            contractAddress: '0x4444444444444444444444444444444444444444',
            kind: 'deposit-with-id',
        })
    })

    it('SDA withdraw: quotes pay mode by the source amount, so a full-balance withdraw never needs more than the balance', async () => {
        mockPreviewSdaTransfer.mockResolvedValue(quote(0))
        const { result } = renderHook(() => useCrossChainTransfer())

        await act(async () => {
            await result.current.calculate({
                source,
                destination: {
                    recipientAddress: RECIPIENT,
                    tokenAddress: USDC_ARB,
                    tokenAmount: '10',
                    tokenDecimals: 6,
                    tokenType: 1,
                    chainId: '8453',
                    tokenSymbol: 'USDC',
                },
                context: 'withdraw',
                contextId: 'charge-1',
            })
        })

        expect(mockPreviewSdaTransfer).toHaveBeenCalledWith(
            expect.objectContaining({ depositor: KERNEL, recipient: RECIPIENT, mode: 'pay', amount: '10' })
        )
        expect(result.current.path).toBe('sda')
        expect(result.current.feeUsd).toBe(0)
        expect(result.current.payAmount).toBe('10.000000')
        expect(result.current.receiveAmount).toBe('10')
        expect(result.current.quoteExpiresAt).toBe('2099-01-01T00:00:00.000Z')
        expect(result.current.error).toBeNull()
    })

    // TASK-22462: the hook only reports the quote; the page gate is tested in
    // crypto-withdraw-confirm.test.tsx. A re-quote must replace feeUsd and the
    // delivered amount, including when a larger amount absorbs the same fee.
    it('SDA withdraw: re-quotes track a fee that consumes the amount, then a larger amount at the same fee', async () => {
        const { result } = renderHook(() => useCrossChainTransfer())
        const requote = async (amount: string, feeUsd: number) => {
            // pay mode: the source amount is what leaves, the fee comes off the delivery
            mockPreviewSdaTransfer.mockResolvedValueOnce({
                ...quote(feeUsd),
                payAmount: amount,
                payAmountUsd: Number(amount),
                receiveAmount: String(Number(amount) - feeUsd),
                receiveAmountUsd: Number(amount) - feeUsd,
            })
            await act(async () => {
                await result.current.calculate({
                    source: { ...source, tokenAmount: amount },
                    destination: {
                        recipientAddress: RECIPIENT,
                        tokenAddress: USDC_ARB,
                        tokenAmount: amount,
                        tokenDecimals: 6,
                        tokenType: 1,
                        chainId: '8453',
                        tokenSymbol: 'USDC',
                    },
                    context: 'withdraw',
                    contextId: 'charge-1',
                })
            })
        }

        await requote('10', 0.5)
        expect(result.current.feeUsd).toBe(0.5)

        await requote('10', 10)
        expect(result.current.feeUsd).toBe(10)
        expect(result.current.receiveAmount).toBe('0')

        await requote('11', 10)
        expect(mockPreviewSdaTransfer).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'pay', amount: '11' }))
        expect(result.current.feeUsd).toBe(10)
        expect(result.current.receiveAmount).toBe('1')
        expect(result.current.error).toBeNull()
    })

    // TASK-22590: USDC on BNB Chain is 18-decimal, but the user sends Arbitrum
    // USDC (6). The destination's units must never leak into the source
    // transfer, or the kernel would try to send 10^12 times the amount.
    it('SDA withdraw to BNB Chain USDC encodes the source transfer in Arbitrum 6-decimal units', async () => {
        const catalogToken = (chainId: string, address: string) =>
            peanutTokenDetails
                .find((c) => c.chainId === chainId)!
                .tokens.find((t) => t.address.toLowerCase() === address.toLowerCase())!
        const bscUsdc = catalogToken('56', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d')
        const arbUsdc = catalogToken('42161', USDC_ARB)
        const SDA = '0x3333333333333333333333333333333333333333'
        mockPreviewSdaTransfer.mockResolvedValue(quote(0))
        const { result } = renderHook(() => useCrossChainTransfer())

        await act(async () => {
            await result.current.calculate({
                source,
                destination: {
                    recipientAddress: RECIPIENT,
                    tokenAddress: bscUsdc.address,
                    tokenAmount: '10.000000000000000000',
                    tokenDecimals: bscUsdc.decimals,
                    tokenType: 1,
                    chainId: '56',
                    tokenSymbol: 'USDC',
                },
                context: 'withdraw',
                contextId: 'charge-bsc',
            })
        })

        expect(bscUsdc.decimals).toBe(18)
        expect(mockPreviewSdaTransfer).toHaveBeenCalledWith(
            expect.objectContaining({ chainIn: 'ARBITRUM', chainOut: 'BINANCE', mode: 'pay', amount: '10' })
        )
        expect(result.current.error).toBeNull()
        const [transfer] = result.current.transactions!
        expect(transfer.to).toBe(USDC_ARB)
        const { functionName, args } = decodeFunctionData({ abi: erc20Abi, data: transfer.data! })
        expect(functionName).toBe('transfer')
        expect(args).toEqual([SDA, parseUnits('10', arbUsdc.decimals)])
        expect(args[1]).toBe(10_000_000n)
    })

    it('SDA pay-request: quotes receive mode by the destination amount (the payer covers any fee)', async () => {
        mockPreviewSdaTransfer.mockResolvedValue(quote(0))
        const { result } = renderHook(() => useCrossChainTransfer())

        await act(async () => {
            await result.current.calculate({
                source: { ...source, tokenAmount: undefined },
                destination: {
                    recipientAddress: RECIPIENT,
                    tokenAddress: USDC_ARB,
                    tokenAmount: '10',
                    tokenDecimals: 6,
                    tokenType: 1,
                    chainId: '8453',
                    tokenSymbol: 'USDC',
                },
                context: 'pay-request',
                contextId: 'charge-3',
            })
        })

        expect(mockPreviewSdaTransfer).toHaveBeenCalledWith(expect.objectContaining({ mode: 'receive', amount: '10' }))
        expect(result.current.error).toBeNull()
    })

    it('bridge path: feeUsd is the quote total, not feeUsd plus a gas component', async () => {
        mockGetBridgeQuote.mockResolvedValue({ ...quote(1.51), isSwap: true })
        const { result } = renderHook(() => useCrossChainTransfer())

        await act(async () => {
            await result.current.calculate({
                source,
                destination: {
                    recipientAddress: RECIPIENT,
                    tokenAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
                    tokenAmount: '0.004',
                    tokenDecimals: 18,
                    tokenType: 0,
                    chainId: '1',
                    tokenSymbol: 'ETH',
                },
                context: 'withdraw',
                contextId: 'charge-2',
            })
        })

        expect(result.current.path).toBe('bridge')
        expect(result.current.feeUsd).toBe(1.51)
        expect(result.current.payAmount).toBe('11.510000')
        expect(result.current.receiveAmount).toBe('10')
        expect(result.current.error).toBeNull()
    })

    // A max withdrawal re-quotes on every sub-cent balance change, so two
    // calculates are routinely in flight. If the older one lands last it used to
    // overwrite the newer numbers — and the affordability gate would then be
    // checking a payAmount the user is not about to send.
    it('a superseded quote landing last does not overwrite the newer one', async () => {
        let releaseFirst: (v: unknown) => void = () => {}
        const first = new Promise((res) => {
            releaseFirst = res
        })
        mockGetBridgeQuote
            .mockImplementationOnce(async () => {
                await first
                return { ...quote(1.51), payAmount: '10.126123', isSwap: true }
            })
            .mockImplementationOnce(async () => ({ ...quote(1.51), payAmount: '10.129999', isSwap: true }))

        const { result } = renderHook(() => useCrossChainTransfer())
        const destination = {
            recipientAddress: RECIPIENT,
            tokenAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' as `0x${string}`,
            tokenAmount: '0.004',
            tokenDecimals: 18,
            tokenType: 0,
            chainId: '1',
            tokenSymbol: 'ETH',
        }

        await act(async () => {
            // A is in flight and stuck; B starts and finishes.
            const a = result.current.calculate({ source, destination, context: 'withdraw', contextId: 'charge-A' })
            await result.current.calculate({ source, destination, context: 'withdraw', contextId: 'charge-B' })
            releaseFirst(undefined)
            await a
        })

        // B is newer, so B's numbers stand even though A resolved last.
        expect(result.current.payAmount).toBe('10.129999')
    })

    // Deploy order: this build must also work against an API that predates the
    // payAmount/receiveAmount rename and still sends amountIn/amountOut.
    it('bridge path: reads the pre-rename amountIn/amountOut when that is all the API sends', async () => {
        const { payAmount, receiveAmount, ...rest } = quote(1.51)
        mockGetBridgeQuote.mockResolvedValue({ ...rest, amountIn: payAmount, amountOut: receiveAmount, isSwap: true })
        const { result } = renderHook(() => useCrossChainTransfer())

        await act(async () => {
            await result.current.calculate({
                source,
                destination: {
                    recipientAddress: RECIPIENT,
                    tokenAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
                    tokenAmount: '0.004',
                    tokenDecimals: 18,
                    tokenType: 0,
                    chainId: '1',
                    tokenSymbol: 'ETH',
                },
                context: 'withdraw',
                contextId: 'charge-3',
            })
        })

        expect(result.current.path).toBe('bridge')
        expect(result.current.payAmount).toBe('11.510000')
        expect(result.current.receiveAmount).toBe('10')
        expect(result.current.error).toBeNull()
    })
})

describe('useCrossChainTransfer — bridge path names its charge', () => {
    const SOURCE = {
        address: '0x1111111111111111111111111111111111111111' as `0x${string}`,
        tokenAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831' as `0x${string}`,
        chainId: '42161',
        tokenAmount: '5',
    }
    const ETH_ON_BASE = {
        recipientAddress: '0x000000000000000000000000000000000000dEaD',
        tokenAddress: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
        tokenAmount: '0.002',
        tokenDecimals: 18,
        tokenType: 0,
        chainId: '8453',
    }

    beforeEach(() => {
        jest.clearAllMocks()
        mockGetBridgeQuote.mockResolvedValue({
            quoteId: 'quote-1',
            isSwap: false,
            amountIn: '5',
            amountOut: '0.002',
            feeUsd: 0.5,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
        })
        mockCommitBridgeQuote.mockResolvedValue({
            kind: 'deposit-with-id',
            contractAddress: '0x2222222222222222222222222222222222222222',
            commitmentId: 'ab',
        })
    })

    it('withdraw: the bridge quote carries context + contextId so the API can bind it', async () => {
        const { result } = renderHook(() => useCrossChainTransfer())

        await act(async () => {
            await result.current.calculate({
                source: SOURCE,
                destination: ETH_ON_BASE,
                context: 'withdraw',
                contextId: 'charge-1',
            })
        })

        expect(mockGetBridgeQuote).toHaveBeenCalledTimes(1)
        expect(mockGetBridgeQuote).toHaveBeenCalledWith(
            expect.objectContaining({ chainOut: 'BASE', tokenOut: 'ETH', context: 'withdraw', contextId: 'charge-1' })
        )
        // the commit names the same charge: the API allows one live commitment per charge
        expect(mockCommitBridgeQuote).toHaveBeenCalledWith('quote-1', false, false, {
            context: 'withdraw',
            contextId: 'charge-1',
        })
        expect(result.current.error).toBeNull()
        expect(result.current.transactions).toHaveLength(2)
    })

    it('claim-xchain: no charge exists, so no context is sent (the gate would refuse it)', async () => {
        const { result } = renderHook(() => useCrossChainTransfer())

        await act(async () => {
            await result.current.calculate({
                source: SOURCE,
                destination: ETH_ON_BASE,
                context: 'claim-xchain',
                contextId: 'pubkey-1',
            })
        })

        const body = mockGetBridgeQuote.mock.calls[0][0] as Record<string, unknown>
        expect(body).not.toHaveProperty('context')
        expect(body).not.toHaveProperty('contextId')
        expect(mockCommitBridgeQuote.mock.calls[0][3]).toBeUndefined()
    })

    // The API answers 409 to a second commitment on a charge until the first
    // one's quote expires (peanut-api-ts reserveBridgeCommitment).
    describe('one live commitment per charge (TASK-23300)', () => {
        const START = new Date('2026-09-01T12:00:00Z')
        const input = {
            source: SOURCE,
            destination: ETH_ON_BASE,
            context: 'withdraw' as const,
            contextId: 'charge-1',
        }

        beforeEach(() => {
            jest.useFakeTimers({ now: START })
            mockGetBridgeQuote.mockImplementation(async () => ({
                quoteId: `quote-${mockGetBridgeQuote.mock.calls.length}`,
                isSwap: false,
                amountIn: '5',
                amountOut: '0.002',
                feeUsd: 0.5,
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
            }))
        })
        afterEach(() => jest.useRealTimers())

        const prepared = async () => {
            const { result } = renderHook(() => useCrossChainTransfer())
            await act(async () => result.current.calculate(input))
            expect(mockCommitBridgeQuote).toHaveBeenCalledTimes(1)
            return result
        }

        it('keeps the prepared transactions while their quote can still be signed', async () => {
            const result = await prepared()
            const { transactions } = result.current

            await act(async () => result.current.calculate(input))

            expect(mockGetBridgeQuote).toHaveBeenCalledTimes(1)
            expect(mockCommitBridgeQuote).toHaveBeenCalledTimes(1)
            expect(result.current.transactions).toBe(transactions)
            expect(result.current.isCalculating).toBe(false)
        })

        it('near the expiry, waits for it and quotes once, also when asked twice', async () => {
            const result = await prepared()
            await act(async () => jest.advanceTimersByTimeAsync(50_000))

            act(() => {
                void result.current.calculate(input)
                void result.current.calculate(input)
            })
            await act(async () => jest.advanceTimersByTimeAsync(10_000))
            // the commitment has only just expired: nothing signable, nothing asked yet
            expect(result.current.isCalculating).toBe(true)
            expect(result.current.transactions).toBeNull()
            expect(mockGetBridgeQuote).toHaveBeenCalledTimes(1)

            await act(async () => jest.advanceTimersByTimeAsync(1_000))
            expect(mockGetBridgeQuote).toHaveBeenCalledTimes(2)
            expect(mockCommitBridgeQuote).toHaveBeenCalledTimes(2)
            expect(result.current.isCalculating).toBe(false)
            expect(result.current.transactions).toHaveLength(2)
        })

        it('an expired quote is quoted again at once', async () => {
            const result = await prepared()
            await act(async () => jest.advanceTimersByTimeAsync(120_000))

            await act(async () => result.current.calculate(input))

            expect(mockCommitBridgeQuote).toHaveBeenCalledTimes(2)
        })

        it('another charge is quoted at once', async () => {
            const result = await prepared()

            await act(async () => result.current.calculate({ ...input, contextId: 'charge-2' }))

            expect(mockCommitBridgeQuote).toHaveBeenLastCalledWith('quote-2', false, false, {
                context: 'withdraw',
                contextId: 'charge-2',
            })
        })

        it('reset ends the wait: nothing is quoted for a screen that was left', async () => {
            const result = await prepared()
            await act(async () => jest.advanceTimersByTimeAsync(50_000))
            act(() => void result.current.calculate(input))

            act(() => result.current.reset())
            await act(async () => jest.advanceTimersByTimeAsync(60_000))

            expect(mockGetBridgeQuote).toHaveBeenCalledTimes(1)
            expect(result.current.isCalculating).toBe(false)
            expect(result.current.transactions).toBeNull()
        })
    })
})

// TASK-24704: EURC and USDe are not worth a dollar, so a deposit address (USDC/USDT
// only) cannot deliver them and the amount is never the delivered token amount.
describe('useCrossChainTransfer — non-USD withdraw tokens take the bridge route', () => {
    const SOURCE = {
        address: KERNEL as `0x${string}`,
        tokenAddress: USDC_ARB as `0x${string}`,
        chainId: '42161',
        tokenAmount: '10',
    }
    const EVM_RECIPIENT = RECIPIENT
    const SOLANA_RECIPIENT = 'Vote111111111111111111111111111111111111111'

    const destination = (chainId: string, tokenAddress: string, recipientAddress: string, decimals: number) => ({
        recipientAddress,
        tokenAddress,
        // the charge stores '0' for these: the amount is the source spend, below
        tokenAmount: '0',
        tokenDecimals: decimals,
        tokenType: 1,
        chainId,
    })

    beforeEach(() => {
        jest.clearAllMocks()
        mockCommitBridgeQuote.mockResolvedValue({
            kind: 'deposit-with-id',
            contractAddress: '0x4444444444444444444444444444444444444444',
            commitmentId: 'ab',
        })
    })

    it.each([
        ['BASE', '8453', 'EURC', '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42', EVM_RECIPIENT, 6],
        ['ETHEREUM', '1', 'EURC', '0x1abaea1f7c830bd89acc67ec4af516284b1bc33c', EVM_RECIPIENT, 6],
        ['OPTIMISM', '10', 'EURC', '0xdcb612005417dc906ff72c87df732e5a90d49e11', EVM_RECIPIENT, 6],
        ['SOLANA', 'solana', 'EURC', 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr', SOLANA_RECIPIENT, 6],
        // Rhino's spelling: a USDE quote fails where a USDe one succeeds
        ['AVALANCHE', '43114', 'USDe', '0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34', EVM_RECIPIENT, 18],
    ])(
        '%s %s: quotes the bridge in pay mode by the USDC spend and shows the delivered token amount',
        async (chainOut, chainId, tokenOut, tokenAddress, recipient, decimals) => {
            mockGetBridgeQuote.mockResolvedValue({
                quoteId: 'q-eurc',
                isSwap: true,
                payAmount: '10',
                receiveAmount: '8.90032',
                feeUsd: 0.03,
                expiresAt: '2099-01-01T00:00:00.000Z',
            })
            const { result } = renderHook(() => useCrossChainTransfer())

            await act(async () => {
                await result.current.calculate({
                    source: SOURCE,
                    destination: destination(chainId, tokenAddress, recipient, decimals),
                    context: 'withdraw',
                    contextId: 'charge-eurc',
                })
            })

            expect(result.current.error).toBeNull()
            expect(result.current.path).toBe('bridge')
            expect(mockPreviewSdaTransfer).not.toHaveBeenCalled()
            expect(mockProvisionSdaTransfer).not.toHaveBeenCalled()
            expect(mockGetBridgeQuote).toHaveBeenCalledWith(
                expect.objectContaining({
                    amount: '10', // the USDC the user spends, never a delivered-token figure
                    tokenIn: 'USDC',
                    tokenOut,
                    chainOut,
                    recipient,
                    mode: 'pay',
                    context: 'withdraw',
                    contextId: 'charge-eurc',
                })
            )
            // what is shown is Rhino's delivered amount, in the delivered token
            expect(result.current.receiveAmount).toBe('8.90032')
            expect(result.current.feeUsd).toBe(0.03)
            // and what is approved is the USDC spend at Arbitrum's 6 decimals
            const approve = decodeFunctionData({
                abi: erc20Abi,
                data: result.current.transactions![0].data as `0x${string}`,
            })
            expect(approve.functionName).toBe('approve')
            expect(approve.args[1]).toBe(parseUnits('10', 6))
        }
    )
})
