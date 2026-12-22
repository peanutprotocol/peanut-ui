jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * A rejected step-up proof is replaced once, through the real callers: the
 * card secrets in rainApi and addBankAccount. Only the network and the
 * passkey prompt are faked.
 */
import { startAuthentication } from '@simplewebauthn/browser'
import { addBankAccount } from '@/app/actions/users'
import { rainApi } from '../rain'
import { clearStepUpToken, primeStepUpToken } from '../step-up'

const mockApiFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
    serverFetch: (...args: unknown[]) => mockApiFetch(...args),
}))
jest.mock('@/utils/auth-token', () => ({ getAuthToken: () => 'jwt-abc' }))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false, getNativeRpId: () => 'peanut.me' }))
jest.mock('@/utils/webauthn-ceremony-telemetry', () => ({
    withCeremonyPurpose: jest.fn((_purpose: string, fn: () => Promise<unknown>) => fn()),
}))

const mockedAuth = startAuthentication as jest.MockedFunction<typeof startAuthentication>

function json(body: unknown, status = 200): Response {
    const response = { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) }
    return { ...response, clone: () => response } as unknown as Response
}
const rejected = () => json({ error: 'Step-up authentication required', code: 'STEP_UP_REQUIRED' }, 401)

/** Answers each request to the gated route in turn; the ceremony always mints `fresh`. */
function answerWith(...answers: Response[]) {
    const proofs: string[] = []
    mockApiFetch.mockImplementation(async (path: string, init: { headers?: Record<string, string> }) => {
        if (path === '/auth/step-up/options') return json({ challenge: 'abc' })
        if (path === '/auth/step-up/verify') return json({ token: 'fresh', expiresIn: 300 })
        proofs.push(init.headers!['x-step-up-token'])
        return answers.shift()!
    })
    return proofs
}

const bankPayload = {} as Parameters<typeof addBankAccount>[0]
const savedAccount = { id: 'account-1', type: 'iban', details: {} }

beforeEach(() => {
    mockApiFetch.mockReset()
    mockedAuth.mockReset()
    mockedAuth.mockResolvedValue({ id: 'cred' } as never)
    clearStepUpToken()
    primeStepUpToken('stale', 300)
})

const cardCalls: [string, () => Promise<unknown>, unknown, unknown][] = [
    ['getCardDetails', () => rainApi.getCardDetails('card-1'), { last4: '4242' }, { last4: '4242' }],
    ['getCardPin', () => rainApi.getCardPin('card-1'), { pin: '1357' }, '1357'],
    ['setCardPin', () => rainApi.setCardPin('card-1', '1357'), { ok: true }, undefined],
]

describe.each(cardCalls)('%s with a rejected proof', (_name, call, answer, result) => {
    it('asks for the passkey once, retries once and succeeds', async () => {
        const proofs = answerWith(rejected(), json(answer))
        await expect(call()).resolves.toEqual(result)
        expect(proofs).toEqual(['stale', 'fresh'])
        expect(mockedAuth).toHaveBeenCalledTimes(1)
    })

    it('surfaces the error when the retry is rejected too', async () => {
        const proofs = answerWith(rejected(), rejected())
        await expect(call()).rejects.toMatchObject({
            message: 'Step-up authentication required',
            status: 401,
            code: 'STEP_UP_REQUIRED',
        })
        expect(proofs).toEqual(['stale', 'fresh'])
        expect(mockedAuth).toHaveBeenCalledTimes(1)
    })
})

describe('addBankAccount with a rejected proof', () => {
    it('asks for the passkey once, retries once and succeeds', async () => {
        const proofs = answerWith(rejected(), json(savedAccount))
        await expect(addBankAccount(bankPayload)).resolves.toMatchObject({ data: { id: 'account-1' } })
        expect(proofs).toEqual(['stale', 'fresh'])
        expect(mockedAuth).toHaveBeenCalledTimes(1)
    })

    it('surfaces the error when the retry is rejected too', async () => {
        const proofs = answerWith(rejected(), rejected())
        await expect(addBankAccount(bankPayload)).resolves.toEqual({ error: 'Step-up authentication required' })
        expect(proofs).toHaveLength(2)
    })

    it('does not send again when the person cancels the passkey', async () => {
        const proofs = answerWith(rejected())
        mockedAuth.mockRejectedValueOnce(Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }))
        await expect(addBankAccount(bankPayload)).resolves.toEqual({ error: 'cancelled' })
        expect(proofs).toEqual(['stale'])
    })
})

describe('what does not retry', () => {
    it('a cancelled passkey', async () => {
        const proofs = answerWith(rejected())
        mockedAuth.mockRejectedValueOnce(Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }))
        await expect(rainApi.getCardDetails('card-1')).rejects.toMatchObject({ name: 'NotAllowedError' })
        expect(proofs).toEqual(['stale'])
    })

    it.each([
        [401, { error: 'Unauthorized' }],
        [401, { error: 'Unauthorized', code: 'SESSION_EXPIRED' }],
        [403, { error: 'Refused', code: 'STEP_UP_REQUIRED' }],
    ])('a %i answered %o', async (status, body) => {
        const proofs = answerWith(json(body, status))
        await expect(rainApi.getCardDetails('card-1')).rejects.toMatchObject({ message: body.error })
        expect(proofs).toEqual(['stale'])
        expect(mockedAuth).not.toHaveBeenCalled()
    })

    it('a caller that brings its own proof, because it runs with no one to ask', async () => {
        const proofs = answerWith(rejected())
        await expect(
            rainApi.getProvisioningAuthorization('card-1', 'apple', { stepUpToken: 'cached' })
        ).rejects.toMatchObject({ status: 401 })
        expect(proofs).toEqual(['cached'])
        expect(mockedAuth).not.toHaveBeenCalled()
    })
})

it('keeps a newer proof that another request obtained meanwhile', async () => {
    const proofs = answerWith(json({ last4: '4242' }))
    const answer = mockApiFetch.getMockImplementation()!
    mockApiFetch.mockImplementationOnce(async (_path: string, init: { headers: Record<string, string> }) => {
        proofs.push(init.headers['x-step-up-token'])
        primeStepUpToken('newer', 300)
        return rejected()
    })
    mockApiFetch.mockImplementation(answer)
    await rainApi.getCardDetails('card-1')
    expect(proofs).toEqual(['stale', 'newer'])
    expect(mockedAuth).not.toHaveBeenCalled()
})
