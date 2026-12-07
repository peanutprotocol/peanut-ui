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
jest.mock('@/components/Settings/AdMeasurementSetting', () => ({
    AdMeasurementSetting: () => <div data-testid="ad-measurement" />,
}))
let mockRewardsV3On = true
jest.mock('@/features/rewards/v3/useRewardsV3Screen', () => ({ useRewardsV3Screen: () => mockRewardsV3On }))

beforeEach(() => {
    mockRewardsV3On = true
})

// TASK-25403: points left Rewards, so the menu names both concerns
describe('Profile menu: Rewards and Badges & points', () => {
    it('opens Badges & points on /badges and Rewards on /rewards', () => {
        renderWithIntl(<Profile />)

        const rowLink = (label: string) => screen.getByText(label, { exact: true }).closest('a')

        expect(rowLink(en.profile.menu.badgesAndPoints)).toHaveAttribute('href', '/badges')
        expect(rowLink(en.profile.menu.rewards)).toHaveAttribute('href', '/rewards')
        // the star stays on the rewards row (open question for konrad)
        expect(within(rowLink(en.profile.menu.rewards)!).getByAltText(en.profile.menu.starAlt)).toBeInTheDocument()
    })

    it('no longer has a row called Points once the v3 rewards screen is on', () => {
        renderWithIntl(<Profile />)

        expect(screen.queryByText(en.profile.menu.points, { exact: true })).not.toBeInTheDocument()
    })

    // the legacy /rewards screen still shows points, so its row keeps the name it had before TASK-25403
    it('keeps the Points label on /rewards while the v3 rewards screen is off', () => {
        mockRewardsV3On = false
        renderWithIntl(<Profile />)

        const row = screen.getByText(en.profile.menu.points, { exact: true }).closest('a')
        expect(row).toHaveAttribute('href', '/rewards')
        expect(screen.queryByText(en.profile.menu.rewards, { exact: true })).not.toBeInTheDocument()
        // B-7: points have their own row while the flag is off, so the badges row names only badges
        expect(screen.getByText(en.profile.menu.badges, { exact: true }).closest('a')).toHaveAttribute(
            'href',
            '/badges'
        )
        expect(screen.queryByText(en.profile.menu.badgesAndPoints, { exact: true })).not.toBeInTheDocument()
        const badges = screen.getByText(en.profile.menu.badges, { exact: true })
        expect(badges.compareDocumentPosition(row!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
})

// TASK-25637: the switch answers late, so it sits last and pops in without moving the menu
it('places the ad measurement switch after every menu group, right before log out', () => {
    renderWithIntl(<Profile />)

    const following = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    const adMeasurement = screen.getByTestId('ad-measurement')
    expect(following(screen.getByText(en.profile.menu.about, { exact: true }), adMeasurement)).toBe(true)
    expect(following(adMeasurement, screen.getByText(en.profile.logOut, { exact: true }))).toBe(true)
})
