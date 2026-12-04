/**
 * The Settings menu (TASK-25133, spec 4.1): four groups, and Verification as the one entry for
 * where the ID check and each payment method stand. Payment methods, Peanut Card and Profile are gone.
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { Profile } from '../index'

jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => '/settings' }))
jest.mock('nuqs', () => ({ useQueryState: () => [false, jest.fn()], parseAsBoolean: { withDefault: () => ({}) } }))
jest.mock('@/hooks/useAboutHelpPreload', () => ({ useAboutHelpPreload: () => {} }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { username: 'lena', fullName: '', showFullName: false } }, logoutUser: jest.fn() }),
}))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ capabilities: {} }) }))
jest.mock('@/i18n/app/locale-context', () => ({ useAppLocale: () => ({ locale: 'en' }) }))
jest.mock('@/context/OtaUpdateContext', () => ({
    useOtaUpdate: () => ({ pendingBundle: null, storeUpdateRequired: false }),
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('../components/ProfileHeader', () => ({ __esModule: true, default: () => null }))

describe('Settings menu', () => {
    it('lists the rows of spec 4.1 in order, with Verification in the second group', () => {
        renderWithIntl(<Profile />)
        const order = [
            'Invite friends to Peanut',
            'Badges & Points',
            // the rewards row is named Points while the legacy rewards screen is live
            'Points',
            'Verification',
            'Statements',
            'Exchange rates and fees',
            'Language',
            'Notifications',
            'Backup',
            'Help center',
            'About Peanut',
        ].map((label) => screen.getByText(label))
        for (let i = 1; i < order.length; i++)
            expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    // Release 171 QA: the last group of five split into settings and help
    it('groups the rows 3 + 4 + 3 + 2', () => {
        renderWithIntl(<Profile />)
        const groupOf = (label: string) => screen.getByText(label).closest('.space-y-4 > div')
        const groups = [
            ['Invite friends to Peanut', 'Badges & Points', 'Points'],
            ['Verification', 'Statements', 'Exchange rates and fees', 'Who handles the money'],
            ['Language', 'Notifications', 'Backup'],
            ['Help center', 'About Peanut'],
        ]
        const nodes = groups.map(([first]) => groupOf(first))
        expect(new Set(nodes).size).toBe(groups.length)
        groups.forEach((labels, i) => {
            for (const label of labels) expect(groupOf(label)).toBe(nodes[i])
            expect(nodes[i]!.children).toHaveLength(labels.length)
        })
    })

    it('Who handles the money opens the partners screen', () => {
        renderWithIntl(<Profile />)
        expect(screen.getByRole('link', { name: /Who handles the money/ })).toHaveAttribute('href', '/profile/partners')
    })

    it('Verification opens the Verification screen', () => {
        renderWithIntl(<Profile />)
        expect(screen.getByRole('link', { name: /Verification/ })).toHaveAttribute('href', '/settings/verification')
    })

    it('has no Payment methods, Peanut Card or Profile row', () => {
        renderWithIntl(<Profile />)
        for (const gone of ['Payment methods', 'Peanut Card', 'Profile'])
            expect(screen.queryByText(gone)).not.toBeInTheDocument()
    })

    it('keeps Log out and Log out all devices', () => {
        renderWithIntl(<Profile />)
        expect(screen.getByRole('button', { name: /Log out$/ })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Log out on all devices' })).toBeInTheDocument()
    })
})
