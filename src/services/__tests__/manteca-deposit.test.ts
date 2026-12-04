import { MantecaDepositOutcomeUnknownError, isDepositOutcomeUnknown, parseMantecaDeposit } from '../manteca-deposit'
import { mantecaApi } from '../manteca'
import { serverFetch } from '@/utils/api-fetch'
import { captureMessage } from '@/utils/sentry-lazy'

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn() }))

const ORDER = {
    id: 'dep-1',
    status: 'PENDING',
    details: {
        depositAddresses: { BANK_TRANSFER: '0000003100000000000001' },
        depositAddress: '0000003100000000000001',
        depositAlias: 'peanut.ars',
        withdrawCostInAsset: '0.01',
        price: '1450.5',
        priceExpireAt: '2026-11-30T20:00:00.000Z',
    },
    stages: {
        '1': { stageType: 'DEPOSIT', asset: 'ARS', thresholdAmount: '14505', useOverflow: true, expireAt: 'x' },
        '3': { stageType: 'WITHDRAW', asset: 'USDC', amount: '10', network: 'ARBITRUM', to: '0xabc' },
    },
}

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response

beforeEach(() => jest.clearAllMocks())

describe('parseMantecaDeposit (Release 171 chaos test)', () => {
    it('accepts an ARS order', () => {
        expect(parseMantecaDeposit(ORDER)).toEqual({ ok: true, value: ORDER })
    })

    it('accepts an order without a deposit address or alias (BRL)', () => {
        const body = { ...ORDER, details: { ...ORDER.details, depositAddress: undefined, depositAlias: undefined } }
        expect(parseMantecaDeposit(body)).toEqual({ ok: true, value: body })
    })

    it.each([
        ['an empty object', {}, '/id'],
        ['null', null, ''],
        ['an array', [ORDER], ''],
        ['an order without details', { ...ORDER, details: undefined }, '/details'],
        [
            'a numeric deposit address',
            { ...ORDER, details: { ...ORDER.details, depositAddress: 12345 } },
            '/details/depositAddress',
        ],
        ['a numeric price', { ...ORDER, details: { ...ORDER.details, price: 1450.5 } }, '/details/price'],
        ['an order without stages', { ...ORDER, stages: undefined }, '/stages'],
        ['an order without the deposit stage', { ...ORDER, stages: { '3': ORDER.stages['3'] } }, '/stages/1'],
        [
            'a numeric threshold',
            { ...ORDER, stages: { ...ORDER.stages, '1': { ...ORDER.stages['1'], thresholdAmount: 1 } } },
            '/stages/1/thresholdAmount',
        ],
        ['an order without the withdraw stage', { ...ORDER, stages: { '1': ORDER.stages['1'] } }, '/stages/3'],
        ['a numeric id', { ...ORDER, id: 12345 }, '/id'],
    ])('rejects %s at %j', (_, body, pointer) => {
        expect(parseMantecaDeposit(body)).toEqual({ ok: false, pointer })
    })
})

describe('mantecaApi over a 200 that is not an order', () => {
    // a POST the API may have acted on: never a plain failure the screen would retry
    it('deposit reports an unknown outcome and the field that broke, never the body', async () => {
        jest.mocked(serverFetch).mockResolvedValue(ok({ id: 'dep-1', details: {} }))
        await expect(
            mantecaApi.deposit({ amount: '100', currency: 'ARS', isUsdDenominated: false })
        ).rejects.toBeInstanceOf(MantecaDepositOutcomeUnknownError)
        expect(captureMessage).toHaveBeenCalledWith(
            'API contract error',
            expect.objectContaining({
                level: 'warning',
                extra: expect.objectContaining({
                    route: '/manteca/deposit',
                    method: 'POST',
                    reason: '#/details/price',
                    status: 200,
                }),
            })
        )
        expect(JSON.stringify(jest.mocked(captureMessage).mock.calls)).not.toContain('dep-1')
    })

    it('deposit returns a valid order', async () => {
        jest.mocked(serverFetch).mockResolvedValue(ok(ORDER))
        await expect(mantecaApi.deposit({ amount: '100', currency: 'ARS', isUsdDenominated: false })).resolves.toEqual(
            ORDER
        )
    })

    it('getOpenDeposit offers no order for a malformed one and keeps "no open order" as null', async () => {
        jest.mocked(serverFetch).mockResolvedValue(ok({ data: { id: 'dep-1' } }))
        await expect(mantecaApi.getOpenDeposit('ARS')).resolves.toEqual({
            error: 'The open deposit order has the wrong shape.',
        })
        expect(captureMessage).toHaveBeenCalledWith(
            'API contract error',
            expect.objectContaining({ extra: expect.objectContaining({ reason: '#/data/details' }) })
        )
        jest.mocked(serverFetch).mockResolvedValue(ok({ data: null }))
        await expect(mantecaApi.getOpenDeposit('ARS')).resolves.toEqual({ data: null })
        // a body without `data` is no answer, not "no open order"
        jest.mocked(serverFetch).mockResolvedValue(ok({}))
        await expect(mantecaApi.getOpenDeposit('ARS')).resolves.toEqual({
            error: 'The open deposit order has the wrong shape.',
        })
        jest.mocked(serverFetch).mockResolvedValue(ok({ data: ORDER }))
        await expect(mantecaApi.getOpenDeposit('ARS')).resolves.toEqual({ data: ORDER })
    })
})

describe('isDepositOutcomeUnknown', () => {
    it.each([
        ['an unreadable 200', new MantecaDepositOutcomeUnknownError()],
        ['a body that is not JSON', new SyntaxError('Unexpected token')],
        ['a response timeout', Object.assign(new Error('x'), { name: 'MutationResponseTimeoutError' })],
        ['a request timeout', Object.assign(new Error('x'), { name: 'ConnectionTimeoutError' })],
        ['a transport failure', new TypeError('Failed to fetch')],
        ['a 500', Object.assign(new Error('x'), { name: 'ApiError', status: 500 })],
    ])('reads %s as unknown', (_, error) => {
        expect(isDepositOutcomeUnknown(error)).toBe(true)
    })

    it.each([
        ['a 400', Object.assign(new Error('x'), { name: 'ApiError', status: 400 })],
        ['a 422 refusal', Object.assign(new Error('x'), { name: 'ApiError', status: 422 })],
        ['a 401', Object.assign(new Error('x'), { name: 'ApiError', status: 401 })],
    ])('reads %s as a refusal', (_, error) => {
        expect(isDepositOutcomeUnknown(error)).toBe(false)
    })
})
