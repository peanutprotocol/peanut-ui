import React from 'react'
import { act, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { KycFeatureActivationStatus } from '@/features/paperwork-verification/KycFeatureActivationStatus'
import { startFeatureReverification } from '@/app/actions/kyc-reverification'
import type { FeatureReportEntry } from '@/types/capabilities'

const mockPush = jest.fn()
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
    usePathname: () => '/add-money',
    useSearchParams: () => new URLSearchParams(),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'sim-user' } }, fetchUser: jest.fn() }),
}))
jest.mock('@/app/actions/kyc-reverification', () => ({
    startFeatureReverification: jest.fn(),
}))
jest.mock('@/features/paperwork-verification/analytics', () => ({
    useKycControl: () => ({ track: jest.fn() }),
}))
jest.mock('@/features/paperwork-verification/FeatureAction', () => ({
    FeatureAction: ({ action }: { action: string }) => <div data-testid="feature-action">{action}</div>,
}))
jest.mock('@/features/paperwork-verification/ReplacementDocumentAction', () => ({
    ReplacementDocumentAction: () => <div data-testid="replacement-doc-action" />,
}))
jest.mock('@/features/paperwork-verification/components/StatusScreens', () => ({
    FeatureReadyScreen: ({ feature }: { feature: string }) => <div data-testid="feature-ready">{feature}</div>,
    FeatureSettingUpScreen: ({ currency }: { currency: string }) => (
        <div data-testid="feature-setting-up">{currency}</div>
    ),
}))

describe('KycFeatureActivationStatus state simulation (no false ready screen)', () => {
    it.each([
        ['non-supplement action_required (questions)', { state: 'action_required', action: 'questions' }],
        ['non-supplement action_required (contact-support)', { state: 'action_required', action: 'contact-support' }],
        ['action_required with no action', { state: 'action_required' }],
        ['unknown future state', { state: 'unexpected_future_state' as FeatureReportEntry['state'] }],
    ] as const)('never renders FeatureReadyScreen for %s', (_label, entry) => {
        renderWithIntl(
            <KycFeatureActivationStatus
                feature="bank"
                result={null}
                accountStatus={entry as FeatureReportEntry}
                isLoading={false}
                onRetry={jest.fn()}
                onBack={jest.fn()}
            />
        )
        expect(screen.queryByTestId('feature-ready')).toBeNull()
        expect(screen.getAllByRole('button').length).toBeGreaterThan(0)
    })

    it('still renders FeatureAction for supplement:* actions', () => {
        renderWithIntl(
            <KycFeatureActivationStatus
                feature="bank"
                result={null}
                accountStatus={{ state: 'action_required', action: 'supplement:poa' }}
                isLoading={false}
                onRetry={jest.fn()}
                onBack={jest.fn()}
            />
        )
        expect(screen.getByTestId('feature-action')).toHaveTextContent('supplement:poa')
    })

    it('renders FeatureReadyScreen when state is on, pending, or setting_up', () => {
        for (const state of ['on', 'pending', 'setting_up'] as const) {
            const { unmount } = renderWithIntl(
                <KycFeatureActivationStatus
                    feature="bank"
                    result={null}
                    accountStatus={{ state }}
                    isLoading={false}
                    onRetry={jest.fn()}
                    onBack={jest.fn()}
                />
            )
            expect(screen.getByTestId('feature-ready')).toHaveTextContent('bank')
            unmount()
        }
    })

    it('renders reverification invitation with primary Verify identity button and Not now link without auto-starting', () => {
        jest.mocked(startFeatureReverification).mockClear()
        const onBack = jest.fn()
        renderWithIntl(
            <KycFeatureActivationStatus
                feature="bank"
                result={null}
                reverification={{
                    kind: 'reverify_for_feature',
                    feature: 'bank',
                    targetProvider: 'BRIDGE',
                    attemptId: null,
                }}
                isLoading={false}
                onRetry={jest.fn()}
                onBack={onBack}
            />
        )
        expect(startFeatureReverification).not.toHaveBeenCalled()
        const primary = screen.getByTestId('feature-reverification-open')
        expect(primary.tagName).toBe('BUTTON')
        expect(primary).toHaveTextContent('Verify identity')
        const notNow = screen.getByTestId('feature-reverification-not-now')
        expect(notNow).toHaveTextContent('Not now')
        fireEvent.click(notNow)
        expect(onBack).toHaveBeenCalledTimes(1)
        expect(startFeatureReverification).not.toHaveBeenCalled()
    })

    it('navigates directly without calling POST when reverification already has a prepared attemptId', async () => {
        mockPush.mockClear()
        jest.mocked(startFeatureReverification).mockClear()
        renderWithIntl(
            <KycFeatureActivationStatus
                feature="bank"
                result={null}
                reverification={{
                    kind: 'reverify_for_feature',
                    feature: 'bank',
                    targetProvider: 'BRIDGE',
                    attemptId: 'attempt-ready',
                    prepared: true,
                }}
                isLoading={false}
                onRetry={jest.fn()}
                onBack={jest.fn()}
            />
        )
        const primary = screen.getByTestId('feature-reverification-open')
        expect(primary).toHaveTextContent('Continue')
        await act(async () => {
            fireEvent.click(primary)
        })
        expect(startFeatureReverification).not.toHaveBeenCalled()
        expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/verify\?mode=reverify&feature=bank/))
    })

    it('renders Continue to restart flow instead of FeatureReadyScreen when reason is identity_restart_pending', () => {
        renderWithIntl(
            <KycFeatureActivationStatus
                feature="bank"
                result={{ kind: 'report', report: { state: 'pending', reason: 'identity_restart_pending' } }}
                isLoading={false}
                onRetry={jest.fn()}
                onBack={jest.fn()}
            />
        )
        expect(screen.queryByTestId('feature-ready')).toBeNull()
        const continueCta = screen.getByTestId('kyc-activation-continue-id-check')
        expect(continueCta).toHaveAttribute('href', '/verify?step=id&restart=1&returnToFeature=1')
    })
})
