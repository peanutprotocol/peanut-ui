/** Rejected or action-required identities route directly to /verify rather than legacy initiation. */
import { findKycDocumentPlan, getKycDocumentStatus } from '@/app/actions/kyc-workflow'
import { PAPERWORK_VERIFICATION_FLOW, type KycDocumentPlan } from '@/app/actions/types/kyc-workflow.types'
import { paperworkVerificationEntryRoute, paperworkVerificationRoute } from '../paperworkVerificationEntry'

jest.mock('@/app/actions/kyc-workflow', () => ({ getKycDocumentStatus: jest.fn(), findKycDocumentPlan: jest.fn() }))

const newFlowPlan = {
    available: true,
    activeAttemptId: null,
    policyVersion: 'v1',
    flow: PAPERWORK_VERIFICATION_FLOW,
    proofOfAddress: null,
    features: { qr: true, bank: false, local: false, card: false },
    routes: [],
} as KycDocumentPlan
const rejectedPlan = { ...newFlowPlan, available: false, flow: null } as KycDocumentPlan

beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(findKycDocumentPlan).mockResolvedValue(newFlowPlan)
})

it('a one-shot ACTION_REQUIRED identity is handled in /verify without legacy entry', async () => {
    jest.mocked(getKycDocumentStatus).mockResolvedValue('ACTION_REQUIRED')
    await expect(paperworkVerificationRoute(newFlowPlan, 'bank')).resolves.toBe('/verify')
    await expect(paperworkVerificationRoute(newFlowPlan, 'local')).resolves.toBe('/verify')
    await expect(paperworkVerificationRoute(newFlowPlan, null)).resolves.toBe('/verify')
    await expect(paperworkVerificationEntryRoute({ corridor: 'SEPA_EU' })).resolves.toBe('/verify')
})

it('a REJECTED attempt routes to /verify', async () => {
    jest.mocked(getKycDocumentStatus).mockResolvedValue('REJECTED')
    await expect(paperworkVerificationRoute(newFlowPlan, 'bank')).resolves.toBe('/verify')
    await expect(paperworkVerificationEntryRoute({ corridor: 'SEPA_EU' })).resolves.toBe('/verify')

    jest.mocked(findKycDocumentPlan).mockResolvedValue(rejectedPlan)
    await expect(paperworkVerificationRoute(rejectedPlan, 'bank')).resolves.toBe('/verify')
    await expect(paperworkVerificationEntryRoute({ corridor: 'SEPA_EU' })).resolves.toBe('/verify')
})
