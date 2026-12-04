/**
 * Runtime decode boundary tests for services migrated in Batch 2
 * (country-waitlist, step-up, invites, tokens-price, signup-geo).
 */
jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { countryWaitlist } from '../country-waitlist'
import { clearStepUpToken, getStepUpToken } from '../step-up'
import { invitesApi } from '../invites'
import { EInviteType } from '../services.types'
import { fetchTokenPrice } from '../tokens-price'
import { apiFetch, serverFetch } from '@/utils/api-fetch'
import { INVALID_RESPONSE_SHAPE_CODE } from '@/utils/api-decode'
import { startAuthentication } from '@simplewebauthn/browser'

jest.mock('@/utils/api-fetch', () => ({
    apiFetch: jest.fn(),
    serverFetch: jest.fn(),
}))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false, getNativeRpId: () => 'peanut.me' }))
jest.mock('@/utils/webauthn-ceremony-telemetry', () => ({
    withCeremonyPurpose: jest.fn((_purpose: string, fn: () => Promise<unknown>) => fn()),
}))
jest.mock('@/utils/passkeyCeremony.utils', () => {
    const actual = jest.requireActual('@/utils/passkeyCeremony.utils')
    return { ...actual, guardPasskeyCeremony: jest.fn((fn: () => Promise<unknown>) => fn()) }
})

const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>
const mockServerFetch = serverFetch as jest.MockedFunction<typeof serverFetch>
const mockStartAuth = startAuthentication as jest.MockedFunction<typeof startAuthentication>

function jsonResp(body: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
        text: async () => JSON.stringify(body),
    } as unknown as Response
}

function badJsonResp(status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => {
            throw new SyntaxError('Unexpected token <')
        },
        text: async () => '<html>bad</html>',
    } as unknown as Response
}

describe('services runtime decode boundary (batch 2)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        clearStepUpToken()
        mockStartAuth.mockResolvedValue({ id: 'cred-1' } as never)
    })

    describe('countryWaitlist', () => {
        it('decodes valid GET and POST responses', async () => {
            mockApiFetch.mockResolvedValueOnce(jsonResp({ joinedAt: null }))
            await expect(countryWaitlist('AR', 'add', 'GET')).resolves.toEqual({ joinedAt: null })

            mockApiFetch.mockResolvedValueOnce(jsonResp({ joinedAt: '2026-12-01T00:00:00Z' }))
            await expect(countryWaitlist('AR', 'add', 'POST')).resolves.toEqual({ joinedAt: '2026-12-01T00:00:00Z' })
        })

        it('rejects malformed 200 with INVALID_RESPONSE_SHAPE', async () => {
            mockApiFetch.mockResolvedValueOnce(jsonResp({}))
            await expect(countryWaitlist('AR', 'add', 'GET')).rejects.toMatchObject({
                code: INVALID_RESPONSE_SHAPE_CODE,
                status: 200,
            })
        })
    })

    describe('getStepUpToken', () => {
        it('rejects malformed options 200 missing challenge as StepUpError', async () => {
            mockApiFetch.mockResolvedValueOnce(jsonResp({}))
            await expect(getStepUpToken()).rejects.toMatchObject({
                name: 'StepUpError',
                message: 'Could not start verification.',
            })
        })

        it('rejects malformed verify 200 missing token/expiresIn as StepUpError', async () => {
            mockApiFetch
                .mockResolvedValueOnce(jsonResp({ challenge: 'abc' }))
                .mockResolvedValueOnce(jsonResp({ token: 'only-token' }))
            await expect(getStepUpToken()).rejects.toMatchObject({
                name: 'StepUpError',
                message: 'Could not confirm it is you.',
            })
        })
    })

    describe('invitesApi', () => {
        it('rejects malformed 200 on getInvites', async () => {
            mockServerFetch.mockResolvedValueOnce(jsonResp({ invitees: [], summary: {} }))
            await expect(invitesApi.getInvites()).rejects.toThrow('Failed to fetch invites')
        })

        it('accepts valid OpenAPI shape on getInvites', async () => {
            const payload = {
                invitees: [],
                summary: {
                    totalInvites: 0,
                    verifiedInvites: 0,
                    pendingInvites: 0,
                    totalDirectPoints: 0,
                    totalContributedPoints: 0,
                    multiplier: 1,
                    totalLifetimeEarnedUsd: 0,
                },
            }
            mockServerFetch.mockResolvedValueOnce(jsonResp(payload))
            await expect(invitesApi.getInvites()).resolves.toEqual(payload)
        })

        it('fails cleanly when acceptInvite receives a non-object or invalid-JSON 200', async () => {
            mockServerFetch.mockResolvedValueOnce(jsonResp([]))
            await expect(invitesApi.acceptInvite('alice', EInviteType.PAYMENT_LINK)).resolves.toMatchObject({
                success: false,
                retryable: false,
                status: 200,
            })

            mockServerFetch.mockResolvedValueOnce(badJsonResp(200))
            await expect(invitesApi.acceptInvite('alice', EInviteType.PAYMENT_LINK)).resolves.toMatchObject({
                success: false,
                retryable: false,
                status: 200,
            })
        })
    })

    describe('fetchTokenPrice', () => {
        it('rejects invalid JSON 200 with Token price is unavailable', async () => {
            mockApiFetch.mockResolvedValueOnce(badJsonResp(200))
            await expect(fetchTokenPrice('0xabc', '42161')).rejects.toThrow('Token price is unavailable')
        })
    })
})
