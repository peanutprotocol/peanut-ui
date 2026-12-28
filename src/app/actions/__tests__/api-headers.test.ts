jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

// integration test: action functions include Content-Type headers and route correctly

import { fetchWithSentry } from '@/utils/sentry.utils'
import { isCapacitor } from '@/utils/capacitor'

jest.mock('@/utils/sentry.utils', () => ({
    fetchWithSentry: jest.fn(() =>
        Promise.resolve({
            ok: true,
            json: () => Promise.resolve({}),
            clone: () => ({ json: () => Promise.resolve({}), text: () => Promise.resolve('') }),
        })
    ),
}))

jest.mock('@/utils/auth-token', () => ({
    authReady: jest.fn(() => Promise.resolve()),
    getAuthHeaders: jest.fn((extra?: Record<string, string>) => ({
        Authorization: 'Bearer test-token',
        ...extra,
    })),
    getAuthToken: jest.fn(() => 'test-token'),
}))

jest.mock('@/constants/general.consts', () => ({
    PEANUT_API_URL: 'https://api.test.com',
}))

jest.mock('@/utils/capacitor', () => ({
    isCapacitor: jest.fn(() => false),
}))

jest.mock('@/services/step-up', () => ({
    STEP_UP_HEADER: 'x-step-up-token',
    requestWithStepUp: jest.fn((send: (proof: string) => Promise<Response>) => send('fresh-proof')),
    withStepUpHeader: jest.fn(async (headers: Record<string, string>) => ({
        ...headers,
        'x-step-up-token': 'fresh-proof',
    })),
}))

// mock getCurrencyPrice for the onramp test
jest.mock('@/app/actions/currency', () => ({
    getCurrencyPrice: jest.fn(() => Promise.resolve({ buy: 1, sell: 1 })),
}))

// mock getCurrencyConfig for the onramp test
jest.mock('@/utils/bridge.utils', () => ({
    getCurrencyConfig: jest.fn(() => ({ currency: 'usd', paymentRail: 'ach_push' })),
}))

const mockFetchWithSentry = fetchWithSentry as jest.MockedFunction<typeof fetchWithSentry>
const mockIsCapacitor = isCapacitor as jest.MockedFunction<typeof isCapacitor>

// helper to extract headers from the most recent fetchWithSentry call
function getLastCallHeaders(): Record<string, string> {
    const calls = mockFetchWithSentry.mock.calls
    const lastCall = calls[calls.length - 1]
    return (lastCall[1]?.headers as Record<string, string>) ?? {}
}

// helper to extract the url from the most recent fetchWithSentry call
function getLastCallUrl(): string {
    const calls = mockFetchWithSentry.mock.calls
    return calls[calls.length - 1][0] as string
}

describe('action functions Content-Type headers', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    afterEach(() => {
        jest.restoreAllMocks()
    })

    it('should include Content-Type in validateInviteCode', async () => {
        const { validateInviteCode } = require('@/app/actions/invites')
        await validateInviteCode('TEST-CODE')

        const headers = getLastCallHeaders()
        expect(headers['Content-Type']).toBe('application/json')
    })

    it("sends validateInviteCode's country only when one is given", async () => {
        const { validateInviteCode } = require('@/app/actions/invites')
        const lastBody = () => JSON.parse(mockFetchWithSentry.mock.calls.at(-1)![1]!.body as string)
        await validateInviteCode('mike', 'AR')
        expect(lastBody()).toEqual({ inviteCode: 'mike', country: 'AR' })
        await validateInviteCode('mike')
        expect(lastBody()).toEqual({ inviteCode: 'mike' })
    })

    it('should include Content-Type in createGuestClaimExternalAccount', async () => {
        const { createGuestClaimExternalAccount } = require('@/app/actions/external-accounts')
        await createGuestClaimExternalAccount('0xlink', '0xsignature', {
            accountType: 'iban',
            accountOwnerType: 'individual',
            iban: 'DE89370400440532013000',
            accountOwnerName: 'Test User',
            currency: 'eur',
        })

        const headers = getLastCallHeaders()
        expect(headers['Content-Type']).toBe('application/json')
    })

    it('should include Content-Type in initiateSumsubKyc', async () => {
        const { initiateSumsubKyc } = require('@/app/actions/sumsub')
        await initiateSumsubKyc()

        const headers = getLastCallHeaders()
        expect(headers['Content-Type']).toBe('application/json')
    })

    it('names the KYC client version on every identity initiate', async () => {
        const { initiateSumsubKyc } = require('@/app/actions/sumsub')
        await initiateSumsubKyc()
        expect(getLastCallUrl()).toBe('https://api.test.com/users/identity')
        expect(getLastCallHeaders()['x-kyc-client']).toBe('4')

        await initiateSumsubKyc({ regionIntent: 'LATAM', crossRegion: true, targetCountry: 'AR' })
        expect(getLastCallHeaders()['x-kyc-client']).toBe('4')
        expect(getLastCallHeaders()['Authorization']).toBe('Bearer test-token')
    })

    it.each(['getBridgeTosLink', 'confirmBridgeTos'])('marks %s as KYC client v4', async (action) => {
        await require('@/app/actions/users')[action]()
        expect(getLastCallHeaders()['x-kyc-client']).toBe('4')
    })

    it('should include Content-Type in updateUserById', async () => {
        const { updateUserById } = require('@/app/actions/users')
        await updateUserById({ name: 'Test' })

        const headers = getLastCallHeaders()
        expect(headers['Content-Type']).toBe('application/json')
        expect(headers['x-step-up-token']).toBeUndefined()
    })

    it('requires step-up for replacement-email issuance and redemption', async () => {
        const { requestEmailChange, updateUserById } = require('@/app/actions/users')
        await requestEmailChange('new@example.com')
        expect(getLastCallHeaders()['x-step-up-token']).toBe('fresh-proof')

        await updateUserById({ userId: 'user', email: 'new@example.com', emailVerificationCode: '123456' })
        expect(getLastCallHeaders()['x-step-up-token']).toBe('fresh-proof')
    })

    it('does not expose the removed legacy initiate-kyc action', () => {
        expect(require('@/app/actions/users').getKycDetails).toBeUndefined()
    })

    it('should include Content-Type in addBankAccount', async () => {
        const { addBankAccount } = require('@/app/actions/users')
        await addBankAccount({
            accountType: 'iban',
            accountOwnerType: 'individual',
            iban: 'DE89370400440532013000',
            accountOwnerName: 'Test User',
            currency: 'eur',
        })

        const headers = getLastCallHeaders()
        expect(headers['Content-Type']).toBe('application/json')
    })

    it('should include Content-Type in confirmBridgeTos', async () => {
        const { confirmBridgeTos } = require('@/app/actions/users')
        await confirmBridgeTos()

        const headers = getLastCallHeaders()
        expect(headers['Content-Type']).toBe('application/json')
    })

    it('should include Content-Type in createOfframp', async () => {
        const { createOfframp } = require('@/app/actions/offramp')
        await createOfframp({
            source: { currency: 'usdc', paymentRail: 'ethereum' },
            destination: { currency: 'usd', paymentRail: 'ach', externalAccountId: 'ext-123' },
        })

        const headers = getLastCallHeaders()
        expect(headers['Content-Type']).toBe('application/json')
    })

    it('should include Content-Type in createOfframpForGuest', async () => {
        const { createOfframpForGuest } = require('@/app/actions/offramp')
        await createOfframpForGuest({
            source: { currency: 'usdc', paymentRail: 'ethereum' },
            destination: { currency: 'usd', paymentRail: 'ach', externalAccountId: 'ext-123' },
        })

        const headers = getLastCallHeaders()
        expect(headers['Content-Type']).toBe('application/json')
    })

    it('should include Content-Type in confirmOfframp', async () => {
        const { confirmOfframp } = require('@/app/actions/offramp')
        await confirmOfframp('transfer-123', '0xabcdef')

        const headers = getLastCallHeaders()
        expect(headers['Content-Type']).toBe('application/json')
    })
})

// Post-proxy-removal: web calls PEANUT_API_URL directly (same as native).
// The historical /api/proxy/{get,patch,delete}/ routing fork is gone.
describe('action functions call PEANUT_API_URL directly on web', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockIsCapacitor.mockReturnValue(false)
    })

    it('should call PEANUT_API_URL directly for POST', async () => {
        const { validateInviteCode } = require('@/app/actions/invites')
        await validateInviteCode('TEST-CODE')
        expect(getLastCallUrl()).toBe('https://api.test.com/invites/validate')
    })

    it('should call PEANUT_API_URL directly for DELETE', async () => {
        const { cancelOnramp } = require('@/app/actions/onramp')
        await cancelOnramp('transfer-123')
        expect(getLastCallUrl()).toBe('https://api.test.com/bridge/onramp/transfer-123/cancel')
    })
})

describe('action functions call backend directly on native', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockIsCapacitor.mockReturnValue(true)
    })

    afterEach(() => {
        mockIsCapacitor.mockReturnValue(false)
    })

    it('should call PEANUT_API_URL directly for POST actions', async () => {
        const { validateInviteCode } = require('@/app/actions/invites')
        await validateInviteCode('TEST-CODE')
        expect(getLastCallUrl()).toBe('https://api.test.com/invites/validate')
    })

    it('should call PEANUT_API_URL directly for DELETE actions', async () => {
        const { cancelOnramp } = require('@/app/actions/onramp')
        await cancelOnramp('transfer-123')
        expect(getLastCallUrl()).toBe('https://api.test.com/bridge/onramp/transfer-123/cancel')
    })
})
