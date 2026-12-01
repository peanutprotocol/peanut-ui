import { mantecaApi } from '../manteca'
import { serverFetch } from '@/utils/api-fetch'

jest.mock('@/utils/api-fetch', () => ({ serverFetch: jest.fn() }))

const params = { amount: '100', currency: 'ARS', isUsdDenominated: false }

const respond = (status: number, body: unknown) =>
    jest.mocked(serverFetch).mockResolvedValue({
        ok: status < 400,
        status,
        json: async () => body,
        text: async () => JSON.stringify(body),
    } as Response)

beforeEach(() => jest.clearAllMocks())

it.each([
    [403, 'MANTECA_ACCOUNT_REJECTED'],
    [400, 'MANTECA_KYC_REQUIRED'],
] as const)('preserves deposit refusal %s/%s', async (status, code) => {
    respond(status, { error: 'Provider refusal', code })

    await expect(mantecaApi.deposit(params)).rejects.toMatchObject({ name: 'ApiError', status, code })
    expect(serverFetch).toHaveBeenCalledTimes(1)
    expect(serverFetch).toHaveBeenCalledWith('/manteca/deposit', expect.objectContaining({ method: 'POST' }))
})

it.each([undefined, null, 403, {}])('ignores malformed deposit error code %s', async (code) => {
    respond(400, { error: 'Legacy refusal', code })

    const failure = await mantecaApi.deposit(params).catch((error: unknown) => error)
    expect(failure).toMatchObject({ name: 'ApiError', status: 400, message: 'Legacy refusal', code: undefined })
})

// Release 171 chaos test: the screen needs the status to tell a server error from a refusal
it('a server error keeps its status, so the screen shows retry copy', async () => {
    respond(500, {})

    await expect(mantecaApi.deposit(params)).rejects.toMatchObject({ name: 'ApiError', status: 500 })
})

it('a dropped connection reaches the screen as the browser error', async () => {
    jest.mocked(serverFetch).mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(mantecaApi.deposit(params)).rejects.toThrow(new TypeError('Failed to fetch'))
})

it('a created order is the answer', async () => {
    // the fields the deposit details read; parseMantecaDeposit holds the rest of that contract
    const order = {
        id: 'syn-1',
        details: { depositAddress: '0000003100000000000001', price: '1450.5', withdrawCostInAsset: '0.01' },
        stages: { '1': { asset: 'ARS', thresholdAmount: '14505' }, '3': { amount: '10' } },
    }
    respond(200, order)

    await expect(mantecaApi.deposit(params)).resolves.toEqual(order)
})
