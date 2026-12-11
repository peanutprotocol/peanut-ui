import { findKycDocumentPlan, getKycDocumentStatus } from '@/app/actions/kyc-workflow'
import type { KycDocumentPlan } from '@/app/actions/types/kyc-workflow.types'
import {
    entryFeature,
    paperworkVerificationEntryRoute,
    paperworkVerificationRoute,
} from '../paperworkVerificationEntry'

jest.mock('@/app/actions/kyc-workflow', () => ({ getKycDocumentStatus: jest.fn(), findKycDocumentPlan: jest.fn() }))
const mockStatus = getKycDocumentStatus as jest.MockedFunction<typeof getKycDocumentStatus>

const plan = (overrides: Partial<KycDocumentPlan> = {}) =>
    ({
        available: true,
        activeAttemptId: null,
        policyVersion: 'v1',
        flow: 'verify-once',
        proofOfAddress: null,
        features: { qr: true, bank: false, local: false, card: true },
        routes: [],
        ...overrides,
    }) as KycDocumentPlan

beforeEach(() => {
    jest.clearAllMocks()
    mockStatus.mockResolvedValue('NOT_STARTED')
})

describe('paperworkVerificationEntryRoute', () => {
    it('names /verify, or the entry’s add-later screen, from the entry itself', async () => {
        jest.mocked(findKycDocumentPlan).mockResolvedValue(plan())
        await expect(paperworkVerificationEntryRoute({ corridor: 'SEPA_EU' })).resolves.toBe('/verify')

        mockStatus.mockResolvedValue('APPROVED')
        await expect(paperworkVerificationEntryRoute({ corridor: 'SEPA_EU' })).resolves.toBe('/verify?feature=bank')
        await expect(paperworkVerificationEntryRoute({ intent: 'LATAM', targetCountry: 'AR' })).resolves.toBe(
            '/verify?feature=local'
        )

        // Legacy flow: null still routes to /verify (never falls back to POST /users/identity).
        mockStatus.mockResolvedValue('NOT_STARTED')
        jest.mocked(findKycDocumentPlan).mockResolvedValue(plan({ available: false, flow: null }))
        await expect(paperworkVerificationEntryRoute({ corridor: 'SEPA_EU' })).resolves.toBe('/verify')
        jest.mocked(findKycDocumentPlan).mockRejectedValue(new Error('KYC plan unavailable'))
        await expect(paperworkVerificationEntryRoute({ corridor: 'SEPA_EU' })).resolves.toBe('/verify')

        jest.mocked(findKycDocumentPlan).mockResolvedValue(plan({ unavailableReason: 'residence_not_supported' }))
        await expect(paperworkVerificationEntryRoute({ corridor: 'SEPA_EU' })).resolves.toBe(
            '/verify?reason=residence_not_supported'
        )
    })
})

describe('paperworkVerificationRoute', () => {
    it('routes both non-paperwork plans and unreadable plans to /verify', async () => {
        await expect(paperworkVerificationRoute(plan({ available: false, flow: null }), null)).resolves.toBe('/verify')
        await expect(paperworkVerificationRoute(null, null)).resolves.toBe('/verify')
        expect(mockStatus).not.toHaveBeenCalled()
    })

    it('sends a user who is not verified yet to /verify', async () => {
        await expect(paperworkVerificationRoute(plan(), 'bank')).resolves.toBe('/verify')
        mockStatus.mockResolvedValue('IN_REVIEW')
        await expect(paperworkVerificationRoute(plan(), null)).resolves.toBe('/verify')
    })

    it('treats a failed status read as unverified after retrying once, routing to /verify', async () => {
        mockStatus.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce('APPROVED')
        await expect(paperworkVerificationRoute(plan(), 'bank')).resolves.toBe('/verify?feature=bank')
        expect(mockStatus).toHaveBeenCalledTimes(2)

        mockStatus.mockClear()
        mockStatus.mockRejectedValue(new Error('server error'))
        await expect(paperworkVerificationRoute(plan(), 'bank')).resolves.toBe('/verify')
        await expect(paperworkVerificationRoute(plan(), null)).resolves.toBe('/verify')
        expect(mockStatus).toHaveBeenCalledTimes(4)
    })

    it('does not retry a status read the caller aborted', async () => {
        const controller = new AbortController()
        mockStatus.mockImplementation(async () => {
            controller.abort()
            throw new Error('aborted')
        })
        await expect(paperworkVerificationRoute(plan(), 'bank', undefined, controller.signal)).rejects.toBeDefined()
        expect(mockStatus).toHaveBeenCalledTimes(1)
    })

    it('keeps retry and final rejection in Smart Paperwork Verification', async () => {
        mockStatus.mockResolvedValue('ACTION_REQUIRED')
        await expect(paperworkVerificationRoute(plan(), null)).resolves.toBe('/verify')
        mockStatus.mockResolvedValue('FAILED' as never)
        await expect(paperworkVerificationRoute(plan(), null)).resolves.toBe('/verify')
        mockStatus.mockResolvedValue('REJECTED')
        await expect(paperworkVerificationRoute(plan(), 'bank')).resolves.toBe('/verify')
    })

    it('treats REVERIFYING as verified, as the API does', async () => {
        mockStatus.mockResolvedValue('REVERIFYING')
        await expect(paperworkVerificationRoute(plan(), 'bank')).resolves.toBe('/verify?feature=bank')
        await expect(paperworkVerificationRoute(plan(), null)).resolves.toBeNull()
    })

    it('sends a verified user to add-later only for a feature not yet saved', async () => {
        mockStatus.mockResolvedValue('APPROVED')
        await expect(paperworkVerificationRoute(plan(), 'bank')).resolves.toBe('/verify?feature=bank')
        await expect(paperworkVerificationRoute(plan(), 'card')).resolves.toBeNull()
        await expect(paperworkVerificationRoute(plan(), 'local')).resolves.toBe('/verify?feature=local')
        await expect(
            paperworkVerificationRoute(plan({ features: { qr: true, bank: false, local: true, card: true } }), 'local')
        ).resolves.toBeNull()
        await expect(paperworkVerificationRoute(plan(), null)).resolves.toBeNull()
    })

    it('routes non-paperwork approved accounts with a known feature to add-later instead of /verify -> /home', async () => {
        mockStatus.mockResolvedValue('APPROVED')
        await expect(
            paperworkVerificationRoute(
                plan({ available: false, flow: null, features: { qr: true, bank: false, local: false, card: false } }),
                'bank'
            )
        ).resolves.toBe('/verify?feature=bank')
    })
})

describe('entryFeature', () => {
    it('maps Bridge corridors and EU or NA intent to the bank feature', () => {
        expect(entryFeature({ intent: 'NA' })).toBe('bank')
        expect(entryFeature({ intent: 'EU' })).toBe('bank')
        for (const corridor of ['SEPA_EU', 'FASTER_PAYMENTS_GB', 'ACH_US', 'SPEI_MX', 'BANK_TRANSFER_CO'] as const) {
            expect(entryFeature({ corridor })).toBe('bank')
        }
    })

    it('maps Manteca corridors, LATAM intent, and Argentina or Brazil to the local feature', () => {
        for (const corridor of ['PIX_BR', 'BANK_TRANSFER_AR'] as const) {
            expect(entryFeature({ corridor })).toBe('local')
        }
        expect(entryFeature({ intent: 'LATAM' })).toBe('local')
        expect(entryFeature({ intent: 'NA', targetCountry: 'AR' })).toBe('local')
        expect(entryFeature({ intent: 'EU', targetCountry: 'BR' })).toBe('local')
    })

    it('leaves unsupported destinations unmapped', () => {
        expect(entryFeature({ targetCountry: 'US' })).toBeNull()
        expect(entryFeature({})).toBeNull()
    })
})
