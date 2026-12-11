import { activateKycFeature } from '@/app/actions/kyc-feature-activation'
import { resolveQrUnlock } from '../qrUnlock'

jest.mock('@/app/actions/kyc-feature-activation', () => ({
    activateKycFeature: jest.fn(),
}))

const mockActivate = activateKycFeature as jest.MockedFunction<typeof activateKycFeature>

describe('resolveQrUnlock', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('routes restart-needed users to /verify?step=id&restart=1', async () => {
        await expect(resolveQrUnlock({ needsRestart: true, identityVerified: true })).resolves.toEqual({
            action: 'navigate',
            path: '/verify?step=id&restart=1',
        })
        expect(mockActivate).not.toHaveBeenCalled()
    })

    it('routes unverified users to /verify preserving returnTo', async () => {
        await expect(
            resolveQrUnlock({ needsRestart: false, identityVerified: false, returnTo: '/qr-pay?qrCode=abc' })
        ).resolves.toEqual({
            action: 'navigate',
            path: '/verify?returnTo=%2Fqr-pay%3FqrCode%3Dabc',
        })
        expect(mockActivate).not.toHaveBeenCalled()
    })

    it.each(['on', 'ready', 'setting_up', 'pending', 'action_required'] as const)(
        'refreshes capabilities instead of looping to /verify when verified user receives report state %s',
        async (state) => {
            mockActivate.mockResolvedValue({ kind: 'report', report: { state } })
            await expect(resolveQrUnlock({ needsRestart: false, identityVerified: true })).resolves.toEqual({
                action: 'refresh',
            })
        }
    )

    it('surfaces an error instead of pushing /verify when activate returns not_requested or failed', async () => {
        mockActivate.mockResolvedValueOnce({ kind: 'report', report: { state: 'not_requested' } })
        await expect(resolveQrUnlock({ needsRestart: false, identityVerified: true })).resolves.toEqual({
            action: 'error',
        })

        mockActivate.mockResolvedValueOnce({ kind: 'failed' })
        await expect(resolveQrUnlock({ needsRestart: false, identityVerified: true })).resolves.toEqual({
            action: 'error',
        })

        mockActivate.mockResolvedValueOnce({ kind: 'conflict', code: 'questions_missing', step: 'occupation' })
        await expect(resolveQrUnlock({ needsRestart: false, identityVerified: true })).resolves.toEqual({
            action: 'error',
        })
    })

    it('navigates to feature reverification on feature_reverification_required', async () => {
        mockActivate.mockResolvedValue({
            kind: 'conflict',
            code: 'feature_reverification_required',
            userMessage: 'Verify again',
            message: 'Reverify',
            error: 'Reverify',
            entry: { kind: 'reverify_for_feature', feature: 'local', targetProvider: 'MANTECA', attemptId: 'att-1' },
        })
        await expect(
            resolveQrUnlock({ needsRestart: false, identityVerified: true, returnTo: '/qr-pay' })
        ).resolves.toEqual({
            action: 'navigate',
            path: '/verify?mode=reverify&feature=local&returnTo=%2Fqr-pay&targetProvider=MANTECA',
        })
    })

    it('returns refused on feature_not_open or refused report state', async () => {
        mockActivate.mockResolvedValueOnce({ kind: 'conflict', code: 'feature_not_open' })
        await expect(resolveQrUnlock({ needsRestart: false, identityVerified: true })).resolves.toEqual({
            action: 'refused',
        })

        mockActivate.mockResolvedValueOnce({ kind: 'report', report: { state: 'refused' } })
        await expect(resolveQrUnlock({ needsRestart: false, identityVerified: true })).resolves.toEqual({
            action: 'refused',
        })
    })
})
