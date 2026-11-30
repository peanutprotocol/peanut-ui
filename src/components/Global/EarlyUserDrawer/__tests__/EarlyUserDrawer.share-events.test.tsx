import type { ReactNode } from 'react'
import { fireEvent, screen } from '@testing-library/react'
import posthog from 'posthog-js'
import { renderWithIntl } from '@/test-utils/intl'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import EarlyUserDrawer from '..'

let mockUser: { user: { userId: string; username?: string } } | null
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/hooks/useAppOrigin', () => ({ useAppOrigin: () => 'https://peanut.me' }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: mockUser, fetchUser: jest.fn() }) }))
jest.mock('@/app/actions/users', () => ({ updateUserById: jest.fn().mockResolvedValue({}) }))
jest.mock('@/features/attention/AskShell', () => ({ AskShell: ({ body }: { body: ReactNode }) => <div>{body}</div> }))
jest.mock('@/components/Global/DocsLink', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: ({ onSuccess }: { onSuccess?: (channel: string) => void }) => (
        <button onClick={() => onSuccess?.('copy_link')}>share</button>
    ),
}))

const capture = posthog.capture as jest.Mock
const renderDrawer = () =>
    renderWithIntl(
        <EarlyUserDrawer
            askId="early-user"
            presentation="drawer"
            onActed={jest.fn()}
            onDismissed={jest.fn()}
            onSnoozed={jest.fn()}
        />
    )

beforeEach(() => {
    capture.mockClear()
    mockUser = { user: { userId: 'alice', username: 'alice' } }
})

describe('EarlyUserDrawer share event', () => {
    it('reports the share with its channel', () => {
        renderDrawer()
        fireEvent.click(screen.getByRole('button', { name: 'share' }))

        expect(capture).toHaveBeenCalledTimes(1)
        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_LINK_SHARED, {
            source: REFERRAL_SOURCES.EARLY_USER_DRAWER,
            link_type: 'invite_code',
            channel: 'copy_link',
        })
    })

    it('reports a link without a handle as carrying no invite', () => {
        mockUser = { user: { userId: 'alice' } }
        renderDrawer()
        fireEvent.click(screen.getByRole('button', { name: 'share' }))

        expect(capture).toHaveBeenCalledWith(
            ANALYTICS_EVENTS.INVITE_LINK_SHARED,
            expect.objectContaining({ link_type: 'none' })
        )
    })
})
