import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import type { ReactNode } from 'react'
import { BadgeStatusDrawer } from '../BadgeStatusDrawer'
import en from '@/i18n/app/messages/en.json'

type MockShareButtonProps = { children?: ReactNode; generateText: () => Promise<string>; onSuccess?: () => void }

const mockShareButton = jest.fn<void, [MockShareButtonProps]>()

jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: (props: MockShareButtonProps) => {
        mockShareButton(props)
        return (
            <button type="button" onClick={props.onSuccess}>
                {props.children}
            </button>
        )
    },
}))
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { username: 'satoshi' } } }) }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/components/Avatar/useAvatarArt', () => ({ useAvatarArt: () => ({}) }))

describe('BadgeStatusDrawer shares the badge it shows (TASK-25435)', () => {
    it('puts the badge code on the share link and on the share events', async () => {
        const posthog = jest.requireMock('posthog-js') as { default: { capture: jest.Mock } }
        render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
                <BadgeStatusDrawer
                    isOpen
                    onClose={jest.fn()}
                    badge={{ code: 'BETA_TESTER', name: 'Beta Tester', iconUrl: '/badges/beta_tester.svg' }}
                />
            </NextIntlClientProvider>
        )

        const shareProps = mockShareButton.mock.calls.at(-1)![0]
        const text = await shareProps.generateText()
        expect(text).toContain('/invite?code=satoshi')
        expect(text).toMatch(/[?&]badge=beta_tester(&|$)/)

        screen.getByRole('button', { name: en.badges.shareAchievement }).click()
        for (const event of ['referral_cta_shown', 'referral_cta_clicked', 'invite_link_shared']) {
            expect(posthog.default.capture).toHaveBeenCalledWith(
                event,
                expect.objectContaining({ source: 'badge_unlock', badge_code: 'BETA_TESTER' })
            )
        }
    })
})
