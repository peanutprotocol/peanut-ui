/** @jest-environment jsdom */
/**
 * Retired profile routes still arrive from outside the app — push and email
 * deep links already delivered, bookmarks, native builds — so each one lands
 * on the page that replaced it, query and all, with the drawer it stands for open.
 */
import { render } from '@testing-library/react'
import type { ComponentType } from 'react'
import ProfileAlias from '@/app/(mobile-ui)/profile/page'
import ProfileDetailsAlias from '@/app/(mobile-ui)/profile/details/page'
import ProfileEditAlias from '@/app/(mobile-ui)/profile/edit/page'
import AccountsAndPaymentsAlias from '@/app/(mobile-ui)/profile/accounts-and-payments/page'
import AccountsAndPaymentsAdditionalAlias from '@/app/(mobile-ui)/profile/accounts-and-payments/additional/page'
import IdentityVerificationAlias from '@/app/(mobile-ui)/profile/identity-verification/page'
import SettingsDetailsAlias from '@/app/(mobile-ui)/settings/details/page'
import PaymentsAlias from '@/app/(mobile-ui)/profile/payments/page'
import AccountsAlias from '@/app/(mobile-ui)/profile/accounts/page'
import type { FeatureReport } from '@/types/capabilities'
import IdentityVerificationAdditionalAlias from '@/app/(mobile-ui)/profile/identity-verification/additional/page'

const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
    useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
}))
// the page loader is a lottie; only the redirect is under test
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => null }))
let mockCapabilities: { isLoading: boolean; capabilities: { features?: FeatureReport } } = {
    isLoading: false,
    capabilities: {},
}
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => mockCapabilities }))

describe('retired profile routes', () => {
    beforeEach(() => {
        mockReplace.mockClear()
        mockCapabilities = { isLoading: false, capabilities: {} }
    })

    it.each<[string, ComponentType, string, string]>([
        ['/profile', ProfileAlias, '?avatar=true', '/settings?avatar=true'],
        [
            '/profile',
            ProfileAlias,
            '?open=residence&returnTo=%2Fcard',
            '/settings/verification?open=residence&returnTo=%2Fcard',
        ],
        // TASK-25133: Profile, Payment methods and Accounts are all on Verification now
        ['/settings/details', SettingsDetailsAlias, '?open=residence', '/settings/verification?open=residence'],
        ['/profile/details', ProfileDetailsAlias, '?open=residence', '/settings/verification?open=residence'],
        ['/profile/edit', ProfileEditAlias, '', '/settings/verification'],
        ['/profile/payments', PaymentsAlias, '', '/settings/verification'],
        // the card recovery and add money residence links
        [
            '/profile/accounts-and-payments',
            AccountsAndPaymentsAlias,
            '?open=residence',
            '/settings/verification?open=residence',
        ],
        ['/profile/accounts', AccountsAlias, '', '/settings/verification?verification=accounts'],
        // a link's own query rides along with the drawer the alias opens
        [
            '/profile/accounts',
            AccountsAlias,
            '?returnTo=%2Fcard',
            '/settings/verification?verification=accounts&returnTo=%2Fcard',
        ],
        [
            '/profile/accounts-and-payments/additional',
            AccountsAndPaymentsAdditionalAlias,
            '',
            '/profile/accounts/additional',
        ],
        // the backend's KYC push and email deep links, with no request open: Home
        [
            '/profile/identity-verification',
            IdentityVerificationAlias,
            '?step=resubmit&provider=bridge',
            '/home?step=resubmit&provider=bridge',
        ],
        [
            '/profile/identity-verification/additional',
            IdentityVerificationAdditionalAlias,
            '',
            '/profile/accounts/additional',
        ],
    ])('%s lands on its replacement with the query kept', (path, Alias, query, target) => {
        window.history.replaceState(null, '', `${path}${query}`)
        render(<Alias />)
        expect(mockReplace).toHaveBeenCalledTimes(1)
        expect(mockReplace).toHaveBeenCalledWith(target)
    })

    describe('/profile/identity-verification (spec 4.4)', () => {
        const report = (bank: FeatureReport['bank']['accounts'], card: FeatureReport['card'] = { state: 'ready' }) =>
            ({
                qr: { state: 'on' },
                bank: { state: 'on', accounts: bank },
                local: { state: 'refused', accounts: {} },
                card,
            }) as FeatureReport

        it('opens the drawer of the account a provider asks about', () => {
            mockCapabilities = {
                isLoading: false,
                capabilities: {
                    features: report({
                        USD: { state: 'on' },
                        EUR: { state: 'action_required', action: 'sumsub:address_of_residence' },
                    }),
                },
            }
            window.history.replaceState(null, '', '/profile/identity-verification')
            render(<IdentityVerificationAlias />)
            expect(mockReplace).toHaveBeenCalledWith('/settings/verification?verification=account&verificationFor=EUR')
        })

        // the card screen holds the card's step, as Home's card task does (Neon review of Release 171)
        it('opens the card screen when the card issuer asks', () => {
            mockCapabilities = {
                isLoading: false,
                capabilities: { features: report({}, { state: 'action_required', action: 'rain:document' }) },
            }
            window.history.replaceState(null, '', '/profile/identity-verification')
            render(<IdentityVerificationAlias />)
            expect(mockReplace).toHaveBeenCalledWith('/card')
        })

        it('waits while the report loads', () => {
            mockCapabilities = { isLoading: true, capabilities: {} }
            window.history.replaceState(null, '', '/profile/identity-verification')
            render(<IdentityVerificationAlias />)
            expect(mockReplace).not.toHaveBeenCalled()
        })

        it('an account the ID check still holds is no request: Home', () => {
            mockCapabilities = {
                isLoading: false,
                capabilities: { features: report({ USD: { state: 'action_required', action: 'verify' } }) },
            }
            window.history.replaceState(null, '', '/profile/identity-verification')
            render(<IdentityVerificationAlias />)
            expect(mockReplace).toHaveBeenCalledWith('/home')
        })
    })
})
