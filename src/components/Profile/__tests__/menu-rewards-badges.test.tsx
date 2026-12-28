import { screen, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { Profile } from '../index'

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('nuqs', () => ({ ...jest.requireActual('nuqs'), useQueryState: () => [false, jest.fn()] }))
jest.mock('@/hooks/useAboutHelpPreload', () => ({ useAboutHelpPreload: () => undefined }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        logoutUser: jest.fn(),
        isLoggingOut: false,
        user: { user: { username: 'tomas', createdAt: '2026-09-10T00:00:00Z' } },
    }),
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
let mockRewardsV3On = true
jest.mock('@/features/rewards/v3/useRewardsV3Screen', () => ({ useRewardsV3Screen: () => mockRewardsV3On }))

beforeEach(() => {
    mockRewardsV3On = true
})

// TASK-25403 moved points to /badges for everyone, so the menu no longer depends on the v3 flag
describe('Profile menu: Rewards and Badges & points', () => {
    it.each([true, false])('opens Badges & points on /badges and Rewards on /rewards (v3 flag %s)', (flagOn) => {
        mockRewardsV3On = flagOn
        renderWithIntl(<Profile />)

        const rowLink = (label: string) => screen.getByText(label, { exact: true }).closest('a')

        expect(rowLink(en.profile.menu.badgesAndPoints)).toHaveAttribute('href', '/badges')
        expect(rowLink(en.profile.menu.rewards)).toHaveAttribute('href', '/rewards')
        // the star stays on the rewards row (open question for konrad)
        expect(within(rowLink(en.profile.menu.rewards)!).getByAltText(en.profile.menu.starAlt)).toBeInTheDocument()
        expect(screen.queryByText('Points', { exact: true })).not.toBeInTheDocument()
        expect(screen.queryByText('Badges', { exact: true })).not.toBeInTheDocument()
    })
})

it('offers a replay below Badges even once Home discovery has ended', () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2027, 1, 1))
    try {
        renderWithIntl(<Profile />)
        expect(screen.getByText(en.wrapped.entry).closest('a')).toHaveAttribute('href', '/home/wrapped')
    } finally {
        clock.mockRestore()
    }
})
