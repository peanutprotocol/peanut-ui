import React from 'react'
import { render, screen } from '@testing-library/react'

jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => React.createElement('img', props as Record<string, string>),
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn() }) }))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: jest.fn(async () => undefined) }),
}))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/context/LinkSendFlowContext', () => ({
    useLinkSendFlow: () => ({
        link: 'https://peanut.me/claim#p=pw',
        attachmentOptions: { message: '' },
        tokenValue: '10',
        resetLinkSendFlow: jest.fn(),
    }),
}))
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ fetchBalance: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { userId: 'u1' }, accounts: [{ type: 'peanut-wallet', identifier: '0xwallet' }] },
    }),
}))
jest.mock('@/components/Claim/useClaimLink', () => ({
    __esModule: true,
    default: () => ({ cancelLinkAndClaim: jest.fn(), pollForClaimConfirmation: jest.fn(async () => true) }),
}))
jest.mock('@/components/0_Bruddle/Toast', () => ({
    useToast: () => ({ success: jest.fn(), error: jest.fn(), info: jest.fn(), warning: jest.fn() }),
}))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({ children }: { children?: React.ReactNode }) => <button>{children}</button>,
}))
jest.mock('@/components/Global/CancelSendLinkDrawer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => <div data-testid="nav" /> }))
jest.mock('@/components/Global/QRCodeWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Global/SuccessViewComponents/SuccessViewDetailsCard', () => ({
    SuccessViewDetailsCard: ({ className }: { className?: string }) => (
        <div data-testid="success-details-card" className={className} />
    ),
}))

import LinkSendSuccessView from '../Success.link.send.view'

const SHORT_SCREEN = '[@media_screen_and_(max-height:740px)]'

describe('LinkSendSuccessView — christmas seated santa', () => {
    afterEach(() => {
        jest.restoreAllMocks()
    })

    it('seats santa on the details card with pt-16, and the short-screen spacing, during the christmas window', () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T12:00:00Z'))
        const { container } = render(<LinkSendSuccessView />)

        expect(screen.getByTestId('seated-santa-edge')).toBeInTheDocument()
        expect(screen.getByTestId('success-details-card')).toHaveClass('pt-16', `${SHORT_SCREEN}:pt-10`)
        // the tighter page gap is what keeps Cancel link above the bottom nav on an iphone se
        expect(container.firstChild).toHaveClass('gap-8', `${SHORT_SCREEN}:gap-4`)
        expect(screen.getByTestId('seated-santa-edge').closest('.gap-4')).toHaveClass(`${SHORT_SCREEN}:gap-3`)
    })

    it('omits santa and extra padding outside the christmas window', () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-10T12:00:00Z'))
        const { container } = render(<LinkSendSuccessView />)

        expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
        expect(screen.getByTestId('success-details-card')).not.toHaveClass('pt-16')
        expect(screen.getByTestId('success-details-card')).not.toHaveClass(`${SHORT_SCREEN}:pt-10`)
        expect(container.firstChild).toHaveClass('gap-8')
        expect(container.firstChild).not.toHaveClass(`${SHORT_SCREEN}:gap-4`)
        expect(container.querySelector(`[class*="max-height:740px"]`)).toBeNull()
    })

    it('leaves santa out on a screen of 600 px or less, where he would push Share link under the bottom nav', () => {
        jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T12:00:00Z'))
        const original = window.matchMedia
        window.matchMedia = ((media: string) => ({
            matches: media === '(max-height: 600px)',
            addEventListener: jest.fn(),
            removeEventListener: jest.fn(),
        })) as unknown as typeof window.matchMedia
        try {
            render(<LinkSendSuccessView />)
            expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
            expect(screen.getByTestId('success-details-card')).not.toHaveClass('pt-16')
        } finally {
            window.matchMedia = original
        }
    })
})
