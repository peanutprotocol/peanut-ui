/** @jest-environment jsdom */
import { ApiError } from '@/services/api-error'
import { accountsApi } from '@/services/accounts'
import { reportArrival } from '@/services/arrival'
import { cardApi } from '@/services/card'
import { consentApi } from '@/services/consent'
import { savedAddressesApi } from '@/services/saved-addresses'
import { verifiedAddressApi } from '@/services/verified-address'
import { reportApiContractError } from '@/utils/api-contracts'
import { INVALID_RESPONSE_SHAPE_CODE } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'

jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn() }))
jest.mock('@/utils/api-contracts', () => ({ reportApiContractError: jest.fn() }))
jest.mock('@/utils/auth-token', () => ({ authReady: jest.fn(async () => {}), getAuthToken: jest.fn(() => 'tok') }))
jest.mock('@/utils/demo', () => ({ isDemoMode: () => false }))
jest.mock('@/utils/capacitor', () => ({ isCapacitor: () => false }))

const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>
const mockReportContract = reportApiContractError as jest.MockedFunction<typeof reportApiContractError>

const okJson = (body: unknown, status = 200) =>
    ({
        ok: true,
        status,
        json: async () => body,
    }) as unknown as Response

const invalidJson = (status = 200) =>
    ({
        ok: true,
        status,
        json: async () => {
            throw new SyntaxError('Unexpected token <')
        },
    }) as unknown as Response

beforeEach(() => jest.clearAllMocks())

describe('API decode boundary batch 1 (arrival, consent, accounts, saved-addresses, card, verified-address)', () => {
    it('arrival: decodes valid prompt and rejects malformed 200', async () => {
        mockApiFetch.mockResolvedValueOnce(okJson({ prompt: 'card' }))
        await expect(reportArrival('AR')).resolves.toBe('card')
        expect(mockReportContract).not.toHaveBeenCalled()

        mockApiFetch.mockResolvedValueOnce(okJson({ prompt: 'unknown_prompt' }))
        await expect(reportArrival('AR')).rejects.toMatchObject({ code: INVALID_RESPONSE_SHAPE_CODE })
        expect(mockReportContract).toHaveBeenCalledWith('/users/me/arrival', 'POST', expect.any(String), 200)
    })

    it('consent: decodes status + accept and rejects malformed 200', async () => {
        const statusBody = {
            documents: [
                {
                    slug: 'tos',
                    currentVersion: '2',
                    acceptedVersion: '1',
                    acceptedAt: null,
                    needsAcceptance: true,
                },
            ],
            needsReConsent: true,
        }
        mockApiFetch.mockResolvedValueOnce(okJson(statusBody))
        await expect(consentApi.getStatus()).resolves.toEqual(statusBody)

        mockApiFetch.mockResolvedValueOnce(okJson({ recorded: 1 }))
        await expect(consentApi.accept([{ slug: 'tos', version: '2' }])).resolves.toEqual({ recorded: 1 })
        expect(mockReportContract).not.toHaveBeenCalled()

        mockApiFetch.mockResolvedValueOnce(okJson({ documents: 'bad' }))
        await expect(consentApi.getStatus()).rejects.toMatchObject({ code: INVALID_RESPONSE_SHAPE_CODE })
        expect(mockReportContract).toHaveBeenCalledWith('/users/consent/status', 'GET', expect.any(String), 200)
    })

    it('accounts: decodes renamed account and rejects malformed 200', async () => {
        const account = {
            id: 'acc-1',
            userId: 'user-1',
            bridgeAccountId: 'ext-1',
            type: 'iban',
            identifier: 'DE89370400440532013000',
            details: {
                bankName: 'N26',
                accountOwnerName: 'Alice',
                countryCode: 'DE',
                countryName: 'Germany',
            },
            label: 'Main',
            lastUsedAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            chainId: null,
            connector: null,
            bic: null,
            routingNumber: null,
            sortCode: null,
            isActive: true,
            deactivationReason: null,
            isPixRecipient: false,
        }
        mockApiFetch.mockResolvedValueOnce(okJson({ account }))
        await expect(accountsApi.rename('acc-1', 'Main')).resolves.toEqual(account)
        expect(mockReportContract).not.toHaveBeenCalled()

        mockApiFetch.mockResolvedValueOnce(okJson({}))
        const err = await accountsApi.rename('acc-1', 'Main').catch((e: unknown) => e)
        expect(err).toBeInstanceOf(ApiError)
        expect(err).toMatchObject({ code: INVALID_RESPONSE_SHAPE_CODE })
        expect(mockReportContract).toHaveBeenCalledWith('/users/accounts/{id}', 'PATCH', expect.any(String), 200)
    })

    it('saved-addresses: decodes list/save/rename and rejects malformed 200', async () => {
        const savedAddress = {
            id: 'sa-1',
            address: '0x1234',
            chainId: '42161',
            nickname: 'Vault',
            lastUsedAt: '2026-01-01T00:00:00.000Z',
            createdAt: '2026-01-01T00:00:00.000Z',
        }
        mockApiFetch.mockResolvedValueOnce(okJson({ savedAddresses: [savedAddress] }))
        await expect(savedAddressesApi.list()).resolves.toEqual([savedAddress])

        mockApiFetch.mockResolvedValueOnce(okJson({ savedAddress }))
        await expect(
            savedAddressesApi.save({ address: '0x1234', chainId: '42161', nickname: 'Vault' })
        ).resolves.toEqual(savedAddress)

        mockApiFetch.mockResolvedValueOnce(okJson({ savedAddress }))
        await expect(savedAddressesApi.rename('sa-1', 'Vault')).resolves.toEqual(savedAddress)
        expect(mockReportContract).not.toHaveBeenCalled()

        mockApiFetch.mockResolvedValueOnce(okJson({ savedAddresses: null }))
        await expect(savedAddressesApi.list()).rejects.toMatchObject({ code: INVALID_RESPONSE_SHAPE_CODE })
        expect(mockReportContract).toHaveBeenCalledWith('/users/saved-addresses', 'GET', expect.any(String), 200)
    })

    it('card: decodes eligibility info and rejects malformed 200', async () => {
        mockApiFetch.mockResolvedValueOnce(okJson({ isEligible: true, geoProhibited: false }))
        await expect(cardApi.getInfo()).resolves.toEqual({ isEligible: true, geoProhibited: false })
        expect(mockReportContract).not.toHaveBeenCalled()

        mockApiFetch.mockResolvedValueOnce(okJson({ isEligible: 'yes' }))
        await expect(cardApi.getInfo()).rejects.toMatchObject({ code: INVALID_RESPONSE_SHAPE_CODE })
        expect(mockReportContract).toHaveBeenCalledWith('/card', 'GET', expect.any(String), 200)
    })

    it('verified-address: returns normalized address, null on 204 or empty {}, and reports non-JSON 200', async () => {
        mockApiFetch.mockResolvedValueOnce(
            okJson({
                streetLine1: '123 Main St',
                city: 'Austin',
                postalCode: '78701',
                subdivisionCode: 'TX',
                countryCode: 'us',
            })
        )
        await expect(verifiedAddressApi.get()).resolves.toEqual({
            streetLine1: '123 Main St',
            city: 'Austin',
            postalCode: '78701',
            subdivisionCode: 'TX',
            countryCode: 'US',
        })

        mockApiFetch.mockResolvedValueOnce(okJson({}))
        await expect(verifiedAddressApi.get()).resolves.toBeNull()
        expect(mockReportContract).not.toHaveBeenCalled()

        mockApiFetch.mockResolvedValueOnce(invalidJson())
        await expect(verifiedAddressApi.get()).resolves.toBeNull()
        expect(mockReportContract).toHaveBeenCalledWith('/users/me/verified-address', 'GET', 'invalid_json:/', 200)
    })
})
