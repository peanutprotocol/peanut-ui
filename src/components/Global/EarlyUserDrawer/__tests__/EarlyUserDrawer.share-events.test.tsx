import type { ReactNode } from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import posthog from 'posthog-js'
import { renderWithIntl } from '@/test-utils/intl'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import EarlyUserDrawer from '..'

// the real ShareButton and share hook: the channel is asserted from the browser api to the event
let mockUser: { user: { userId: string; username?: string } } | null
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => ({ info: jest.fn(), error: jest.fn() }) }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/hooks/useAppOrigin', () => ({ useAppOrigin: () => 'https://peanut.me' }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: mockUser, fetchUser: jest.fn() }) }))
jest.mock('@/app/actions/users', () => ({ updateUserById: jest.fn().mockResolvedValue({}) }))
jest.mock('@/features/attention/AskShell', () => ({ AskShell: ({ body }: { body: ReactNode }) => <div>{body}</div> }))
jest.mock('@/components/Global/DocsLink', () => ({ __esModule: true, default: () => null }))

const capture = posthog.capture as jest.Mock
const shareCta = () => screen.getByRole('button', { name: /share/i })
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
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: jest.fn().mockResolvedValue(undefined) },
    })
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
})

describe('EarlyUserDrawer share event', () => {
    it('reports native_share when the share sheet completes', async () => {
        Object.defineProperty(navigator, 'share', { configurable: true, value: jest.fn().mockResolvedValue(undefined) })
        renderDrawer()
        fireEvent.click(shareCta())

        await waitFor(() => expect(capture).toHaveBeenCalledTimes(1))
        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_LINK_SHARED, {
            source: REFERRAL_SOURCES.EARLY_USER_DRAWER,
            link_type: 'invite_code',
            channel: 'native_share',
        })
    })

    it('reports copy_link when only the clipboard carried it', async () => {
        renderDrawer()
        fireEvent.click(shareCta())

        await waitFor(() => expect(capture).toHaveBeenCalledTimes(1))
        expect(capture).toHaveBeenCalledWith(
            ANALYTICS_EVENTS.INVITE_LINK_SHARED,
            expect.objectContaining({ channel: 'copy_link' })
        )
    })

    it('reports a link without a handle as carrying no invite', async () => {
        mockUser = { user: { userId: 'alice' } }
        renderDrawer()
        fireEvent.click(shareCta())

        await waitFor(() =>
            expect(capture).toHaveBeenCalledWith(
                ANALYTICS_EVENTS.INVITE_LINK_SHARED,
                expect.objectContaining({ link_type: 'none' })
            )
        )
    })
})
