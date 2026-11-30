import { screen, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { Profile } from '../index'

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('nuqs', () => ({ ...jest.requireActual('nuqs'), useQueryState: () => [false, jest.fn()] }))
jest.mock('@/hooks/useAboutHelpPreload', () => ({ useAboutHelpPreload: () => undefined }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ logoutUser: jest.fn(), isLoggingOut: false, user: { user: { username: 'tomas' } } }),
}))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: true }) }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/hooks/useCardSurfaceAccess', () => ({
    useCardSurfaceAccess: () => ({ showCardSurface: false, cardHref: '/card' }),
}))
jest.mock('@/i18n/app/locale-context', () => ({ useAppLocale: () => ({ locale: 'en' }) }))
jest.mock('@/context/OtaUpdateContext', () => ({
    useOtaUpdate: () => ({ pendingBundle: null, storeUpdateRequired: false }),
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('../components/ProfileHeader', () => ({ __esModule: true, default: () => null }))

// TASK-25403: points left Rewards, so the menu names both concerns
describe('Profile menu: Rewards and Badges & Points', () => {
    it('opens Badges & Points on /badges and Rewards on /rewards', () => {
        renderWithIntl(<Profile />)

        const rowLink = (label: string) => screen.getByText(label, { exact: true }).closest('a')

        expect(rowLink(en.profile.menu.badgesAndPoints)).toHaveAttribute('href', '/badges')
        expect(rowLink(en.profile.menu.rewards)).toHaveAttribute('href', '/rewards')
        // the star stays on the rewards row (open question for konrad)
        expect(within(rowLink(en.profile.menu.rewards)!).getByAltText(en.profile.menu.starAlt)).toBeInTheDocument()
    })

    it('no longer has a row called Points', () => {
        renderWithIntl(<Profile />)

        expect(screen.queryByText('Points', { exact: true })).not.toBeInTheDocument()
    })
})
