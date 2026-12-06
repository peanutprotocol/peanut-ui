/** the send-link success screen reports how its link left. */
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import posthog from 'posthog-js'

const mockReplace = jest.fn()
const mockCancelLinkAndClaim = jest.fn()
const mockPollForClaimConfirmation = jest.fn(async () => true)
const mockInvalidateQueries = jest.fn(async () => undefined)
const mockToast = { success: jest.fn(), error: jest.fn(), info: jest.fn(), warning: jest.fn() }
const mockCaptureException = jest.fn()
const mockResetLinkSendFlow = jest.fn()

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}))
jest.mock('@sentry/nextjs', () => ({ captureException: mockCaptureException }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/context/LinkSendFlowContext', () => ({
    useLinkSendFlow: () => ({
        link: 'https://peanut.me/claim#p=pw',
        attachmentOptions: { message: '' },
        tokenValue: '10',
        resetLinkSendFlow: mockResetLinkSendFlow,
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
    default: () => ({
        cancelLinkAndClaim: mockCancelLinkAndClaim,
        pollForClaimConfirmation: mockPollForClaimConfirmation,
    }),
}))
jest.mock('@/components/0_Bruddle/Toast', () => ({ useToast: () => mockToast }))
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: ({
        children,
        onClick,
        disabled,
    }: {
        children?: React.ReactNode
        onClick?: () => void
        disabled?: boolean
    }) => (
        <button onClick={onClick} disabled={disabled}>
            {children}
        </button>
    ),
}))
jest.mock('@/components/Global/CancelSendLinkDrawer', () => ({
    __esModule: true,
    default: ({ showCancelLinkDrawer, onClick }: { showCancelLinkDrawer: boolean; onClick: () => void }) =>
        showCancelLinkDrawer ? (
            <button data-testid="confirm-cancel" onClick={onClick}>
                confirm
            </button>
        ) : null,
}))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ onPrev }: { onPrev?: () => void }) => (
        <button data-testid="nav-back" onClick={onPrev}>
            back
        </button>
    ),
}))
jest.mock('@/components/Global/QRCodeWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: ({ onSuccess }: { onSuccess?: (channel: string) => void }) => (
        <button onClick={() => onSuccess?.('native_share')}>share link</button>
    ),
}))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Global/SuccessViewComponents/SuccessViewDetailsCard', () => ({
    SuccessViewDetailsCard: () => null,
}))

import LinkSendSuccessView from '../Success.link.send.view'

// the claimer of a send link is credited to the sender, so this is a share surface
test('send_link_shared keeps its amount and gains the share channel', () => {
    render(<LinkSendSuccessView />)
    fireEvent.click(screen.getByRole('button', { name: 'share link' }))

    expect(posthog.capture).toHaveBeenCalledWith('send_link_shared', { amount: '10', channel: 'native_share' })
})
