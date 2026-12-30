/** @jest-environment jsdom */
import { ApiError } from '@/services/api-error'
import {
    claimDepositAccount,
    fetchDepositAccounts,
    keepDepositAccount,
    orderExtraAccount,
    renewDepositAccount,
} from '@/services/deposit-accounts'
import { reportApiContractError } from '@/utils/api-contracts'
import { INVALID_RESPONSE_SHAPE_CODE } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'

jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn() }))
jest.mock('@/utils/api-contracts', () => ({ reportApiContractError: jest.fn() }))
jest.mock('@/utils/kyc-client-headers', () => ({ kycClientHeaders: () => ({}) }))

const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>
const mockReportContract = reportApiContractError as jest.MockedFunction<typeof reportApiContractError>

beforeEach(() => jest.clearAllMocks())

describe('deposit-accounts service decode boundary', () => {
    it('decodes a valid GET /users/deposit-accounts snapshot cleanly', async () => {
        const account = {
            id: 'acc-1',
            railId: 'bridge.sepa_eu',
            country: 'PT',
            currency: 'EUR',
            status: 'active',
            isPrimary: true,
            matching: { nameOnAccount: 'user', sender: 'anyone' },
            instructions: { accountHolderName: 'Alice', paymentRails: ['sepa'] },
        }
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                depositAccounts: [account],
                claimable: [],
                unavailable: [],
                accountLimit: 2,
                accountsHeld: 1,
            }),
        } as unknown as Response)

        await expect(fetchDepositAccounts()).resolves.toEqual({
            accounts: [account],
            claimable: [],
            unavailable: [],
            accountLimit: 2,
            accountsHeld: 1,
        })
        expect(mockReportContract).not.toHaveBeenCalled()
    })

    it('reports malformed 200 shape from GET /users/deposit-accounts through reportApiContractError', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({}),
        } as unknown as Response)

        await expect(fetchDepositAccounts()).rejects.toMatchObject({
            name: 'ApiError',
            code: INVALID_RESPONSE_SHAPE_CODE,
            message: 'The deposit accounts have the wrong shape.',
        })
        expect(mockReportContract).toHaveBeenCalledWith('/users/deposit-accounts', 'GET', '#/depositAccounts', 200)
    })

    it('reports invalid JSON from GET /users/deposit-accounts through reportApiContractError', async () => {
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => {
                throw new SyntaxError('Unexpected token <')
            },
        } as unknown as Response)

        await expect(fetchDepositAccounts()).rejects.toMatchObject({
            name: 'ApiError',
            code: INVALID_RESPONSE_SHAPE_CODE,
            message: 'The deposit accounts have the wrong shape.',
        })
        expect(mockReportContract).toHaveBeenCalledWith('/users/deposit-accounts', 'GET', 'invalid_json:/', 200)
    })

    it.each([
        ['null', null],
        ['empty object', {}],
        ['unknown outcome', { outcome: 'surprise' }],
    ])(
        'rejects malformed 200 %s from POST /users/deposit-accounts with INVALID_RESPONSE_SHAPE',
        async (_label, body) => {
            mockApiFetch.mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => body,
            } as unknown as Response)

            const err = await claimDepositAccount('SEPA_EU').catch((e: unknown) => e)
            expect(err).toBeInstanceOf(ApiError)
            expect(err).toMatchObject({ code: INVALID_RESPONSE_SHAPE_CODE })
            expect(mockReportContract).toHaveBeenCalledWith('/users/deposit-accounts', 'POST', expect.any(String), 200)
        }
    )

    it('accepts a valid POST /users/deposit-accounts response', async () => {
        const body = { outcome: 'endorsement_pending' as const }
        mockApiFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => body,
        } as unknown as Response)

        await expect(claimDepositAccount('SEPA_EU')).resolves.toEqual(body)
        expect(mockReportContract).not.toHaveBeenCalled()
    })
})

describe('the swap and keep requests', () => {
    const answer = (status: number, body: unknown) =>
        mockApiFetch.mockResolvedValue({
            ok: status < 400,
            status,
            json: async () => body,
            text: async () => JSON.stringify(body),
            clone: () => ({ text: async () => JSON.stringify(body) }),
        } as unknown as Response)

    it.each([
        ['a swap', 'acc-usd', { method: 'SEPA_EU', swapFrom: 'acc-usd' }],
        ['an ordinary claim', undefined, { method: 'SEPA_EU' }],
    ])('%s names exactly the account it gives up', async (_name, swapFrom, body) => {
        answer(200, { outcome: 'endorsement_pending' })
        await claimDepositAccount('SEPA_EU', swapFrom)
        expect(JSON.parse(String(mockApiFetch.mock.calls[0][1]?.body))).toEqual(body)
    })

    it('keeps the account it was given, says until when, and passes a refusal on', async () => {
        answer(200, { closesAt: '2027-02-27T00:00:00.000Z' })
        await expect(keepDepositAccount('acc/1')).resolves.toBe('2027-02-27T00:00:00.000Z')
        expect(mockApiFetch).toHaveBeenCalledWith('/users/deposit-accounts/acc%2F1/keep', { method: 'POST' })

        answer(409, { error: 'This account is already closing' })
        await expect(keepDepositAccount('acc-1')).rejects.toMatchObject({ status: 409 })
    })
})

describe('accounts that cost money', () => {
    const answers = (body: unknown) =>
        mockApiFetch.mockResolvedValue({ ok: true, status: 200, json: async () => body } as unknown as Response)
    const payment = { chargeId: '7d9f1f6a-1f0e-4a53-9c1b-0c9f3f2f6a10', amountUsd: 10, months: 6, status: 'open' }
    const extra = {
        railId: 'bridge.sepa_eu',
        method: 'SEPA_EU',
        country: 'DEU',
        currency: 'EUR',
        matching: { sender: 'anyone' },
        blockedBy: 'account-limit',
        extra: true,
    }

    it('offers one only together with its price', async () => {
        answers({ depositAccounts: [], claimable: [extra] })
        expect((await fetchDepositAccounts()).claimable[0].extra).toBeUndefined()
        const extraAccounts = { offer: { priceUsd: 10, months: 6, left: 4 }, payments: [] }
        answers({ depositAccounts: [], claimable: [extra], extraAccounts })
        const read = await fetchDepositAccounts()
        expect(read.claimable[0].extra).toBe(true)
        expect(read.extraAccounts).toEqual(extraAccounts)
    })

    it('refuses a price that is not a number', async () => {
        answers({ depositAccounts: [], extraAccounts: { offer: { priceUsd: '10', months: 6, left: 4 }, payments: [] } })
        await expect(fetchDepositAccounts()).rejects.toMatchObject({ code: INVALID_RESPONSE_SHAPE_CODE })
    })

    it('orders one with payExtra, and never with a swap', async () => {
        answers({ outcome: 'payment_required', payment })
        await expect(orderExtraAccount('SEPA_EU')).resolves.toMatchObject({ payment })
        expect(JSON.parse(mockApiFetch.mock.calls[0][1]!.body as string)).toEqual({
            method: 'SEPA_EU',
            payExtra: true,
        })
    })

    it('renews by the account id', async () => {
        answers({ outcome: 'renewed', paidUntil: '2027-12-30T00:00:00.000Z' })
        await expect(renewDepositAccount('acct')).resolves.toMatchObject({ outcome: 'renewed' })
        expect(mockApiFetch).toHaveBeenCalledWith('/users/deposit-accounts/acct/renew', { method: 'POST' })
    })
})
