/** @jest-environment jsdom */
/**
 * Both withdraw calls flattened every throw into `{ error }`, including
 * serverFetch's transport failures. The page's `if (result.error)` branch then
 * returned before its catch ran, so the network-triage capture this flow
 * depends on never fired for the failure class it exists to record
 * (TASK-21956) — the money leg of an offramp dying over a dead network left no
 * queryable Sentry event at all.
 *
 * These reject serverFetch itself rather than mocking the service, because the
 * bug lived in the service's own catch: a test stubbing mantecaApi would have
 * passed against the broken code.
 */
import { mantecaApi } from '@/services/manteca'
import { registerEphemeralArtifact, requiresPasskeyRetry, submitSignedSpend } from '@/hooks/wallet/signSpendRetry'
import { serverFetch } from '@/utils/api-fetch'

jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn(), serverFetch: jest.fn() }))

const mockServerFetch = serverFetch as jest.MockedFunction<typeof serverFetch>

function transportError(name: string): Error {
    const e = new Error('Service temporarily unavailable')
    e.name = name
    return e
}

const withdrawBody = {
    kind: 'rainWithdrawal' as const,
    priceLockCode: 'lock-1',
    amount: '10',
    destinationAddress: '0xabc',
    currency: 'ARS',
    signedRainWithdrawal: {} as never,
    chainId: '8453',
}

const initBody = { amount: '10', currency: 'ARS', country: 'AR' } as never

beforeEach(() => jest.clearAllMocks())

describe('manteca withdraw transport failures', () => {
    it.each(['ServiceUnavailableError', 'ConnectionTimeoutError', 'MutationResponseTimeoutError', 'AbortError'])(
        'rethrows %s from the submit call so the page can triage or recover it',
        async (name) => {
            mockServerFetch.mockRejectedValue(transportError(name))
            await expect(mantecaApi.withdrawWithSignedTx(withdrawBody)).rejects.toMatchObject({ name })
        }
    )

    it('rethrows SyntaxError on non-JSON gateway 502/504 responses so recovery runs instead of clearing the hold', async () => {
        mockServerFetch.mockResolvedValue({
            ok: false,
            status: 502,
            json: async () => {
                throw new SyntaxError('Unexpected token < in JSON')
            },
        } as unknown as Response)
        await expect(mantecaApi.withdrawWithSignedTx(withdrawBody)).rejects.toBeInstanceOf(SyntaxError)
    })

    it.each(['ServiceUnavailableError', 'ConnectionTimeoutError', 'MutationResponseTimeoutError', 'AbortError'])(
        'rethrows %s from the lock-rate call so the page can triage it',
        async (name) => {
            mockServerFetch.mockRejectedValue(transportError(name))
            await expect(mantecaApi.initiateWithdraw(initBody)).rejects.toMatchObject({ name })
        }
    )

    it('rethrows SyntaxError on a non-JSON gateway page from the lock-rate call, never its raw text', async () => {
        mockServerFetch.mockResolvedValue({
            ok: false,
            status: 504,
            json: async () => {
                throw new SyntaxError('Unexpected token < in JSON')
            },
        } as unknown as Response)
        await expect(mantecaApi.initiateWithdraw(initBody)).rejects.toBeInstanceOf(SyntaxError)
    })

    it('rethrows a native WebView fetch rejection, the Android failure shape', async () => {
        mockServerFetch.mockRejectedValue(new TypeError('Load failed'))
        await expect(mantecaApi.withdrawWithSignedTx(withdrawBody)).rejects.toBeInstanceOf(TypeError)
    })

    it('still flattens a non-transport error, so deliberate error copy is unaffected', async () => {
        mockServerFetch.mockRejectedValue(new Error('CUIT_MISMATCH'))
        await expect(mantecaApi.withdrawWithSignedTx(withdrawBody)).resolves.toEqual({ error: 'CUIT_MISMATCH' })
    })

    it('still returns the server error body on a non-ok response, with its status', async () => {
        mockServerFetch.mockResolvedValue({
            ok: false,
            status: 500,
            json: async () => ({ error: 'TAX_ID_MISMATCH', message: 'nope' }),
        } as Response)
        await expect(mantecaApi.withdrawWithSignedTx(withdrawBody)).resolves.toEqual({
            error: 'TAX_ID_MISMATCH',
            message: 'nope',
            status: 500,
        })
    })

    it.each([
        ['null', null],
        ['empty object', {}],
        ['object with non-string error and no code', { error: 502, message: 'Bad Gateway' }],
    ])(
        'throws SyntaxError when a 5xx response body is %s so double-send recovery runs instead of clearing the hold',
        async (_label, body) => {
            mockServerFetch.mockResolvedValue({
                ok: false,
                status: 502,
                json: async () => body,
            } as Response)
            await expect(mantecaApi.withdrawWithSignedTx(withdrawBody)).rejects.toBeInstanceOf(SyntaxError)
        }
    )

    it('preserves HTTP status when a 4xx response body is JSON null instead of losing status to TypeError', async () => {
        mockServerFetch.mockResolvedValue({
            ok: false,
            status: 400,
            json: async () => null,
        } as Response)
        await expect(mantecaApi.withdrawWithSignedTx(withdrawBody)).resolves.toEqual({
            error: 'Failed to complete withdraw.',
            message: undefined,
            status: 400,
        })
    })

    it.each([
        ['null', null],
        ['empty object', {}],
        ['object missing status', { id: 'ramp-1' }],
    ])('rejects a 200 %s response as SyntaxError so recovery runs instead of false success', async (_label, body) => {
        mockServerFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => body,
        } as Response)
        await expect(mantecaApi.withdrawWithSignedTx(withdrawBody)).rejects.toBeInstanceOf(SyntaxError)
    })
})

it('preserves the corporate-unavailability code from the withdrawal response', async () => {
    const body = {
        error: 'Transfers temporarily unavailable',
        message: 'Check Activity',
        code: 'MANTECA_TEMPORARILY_UNAVAILABLE',
    }
    mockServerFetch.mockResolvedValue({ ok: false, json: async () => body } as Response)
    await expect(mantecaApi.withdrawWithSignedTx(withdrawBody)).resolves.toEqual(body)
    await expect(mantecaApi.initiateWithdraw(initBody)).resolves.toEqual({ error: body.error, code: body.code })
})

describe('Manteca account rejection wire code', () => {
    const body = {
        error: 'Manteca closed this account for deposits and withdrawals in this country',
        code: 'MANTECA_ACCOUNT_REJECTED',
    }

    it.each([
        ['withdrawal quote', () => mantecaApi.initiateWithdraw(initBody)],
        [
            'signed UserOp submission',
            () => mantecaApi.withdrawWithSignedTx({ ...withdrawBody, kind: 'userOp' } as never),
        ],
        ['signed Rain withdrawal submission', () => mantecaApi.withdrawWithSignedTx(withdrawBody)],
    ])('preserves the code on %s', async (_label, request) => {
        mockServerFetch.mockResolvedValue({ ok: false, json: async () => body } as Response)
        await expect(request()).resolves.toMatchObject(body)
    })

    it('preserves MANTECA_KYC_REQUIRED as a distinct legacy wire code', async () => {
        const kyc = { error: 'Complete account setup', code: 'MANTECA_KYC_REQUIRED' }
        mockServerFetch.mockResolvedValue({ ok: false, json: async () => kyc } as Response)
        await expect(mantecaApi.initiateWithdraw(initBody)).resolves.toMatchObject(kyc)
    })
})

describe('withdraw transport to sign-only retry guard', () => {
    it.each([
        ['USER_OP_REVERTED', true],
        ['USER_OP_RECEIPT_TIMEOUT', false],
        [undefined, false],
    ])('preserves code=%s and pins only a confirmed revert', async (code, pinned) => {
        const account = `0xwithdraw-${String(code)}`
        const artifact = registerEphemeralArtifact({}, account)
        mockServerFetch.mockResolvedValue({
            ok: false,
            json: async () => ({ error: 'Payment failed', message: 'Please try later', code }),
        } as Response)
        const result = await submitSignedSpend(artifact, () => mantecaApi.withdrawWithSignedTx(withdrawBody))
        expect(result.code).toBe(code)
        expect(requiresPasskeyRetry(account)).toBe(pinned)
        expect(mockServerFetch).toHaveBeenCalledTimes(1)
    })
})
