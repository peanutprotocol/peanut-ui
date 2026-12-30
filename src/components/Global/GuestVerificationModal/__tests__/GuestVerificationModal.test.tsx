import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { isCapacitor } from '@/utils/capacitor'
import { readInviteCode } from '@/utils/invite-stash'
import { GuestVerificationModal } from '..'

const mockPush = jest.fn()

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isCapacitor: jest.fn(() => false),
}))
jest.mock('../../ActionModal', () => ({
    __esModule: true,
    default: ({ ctas }: { ctas: { text: string; onClick: () => void }[] }) => (
        <>
            {ctas.map((cta) => (
                <button key={cta.text} onClick={cta.onClick}>
                    {cta.text}
                </button>
            ))}
        </>
    ),
}))

const CLAIM = '/claim?c=42161&v=v4.3&i=12&step=regional-claim&method=pix#p=secret'

const start = () => {
    render(
        <IntlWrapper>
            <GuestVerificationModal
                isOpen
                onClose={jest.fn()}
                description="d"
                secondaryCtaLabel="other"
                redirectToVerification
                inviterUsername="alice"
            />
        </IntlWrapper>
    )
    fireEvent.click(screen.getAllByRole('button')[0])
}

describe('GuestVerificationModal with an inviter', () => {
    beforeEach(() => {
        mockPush.mockClear()
        localStorage.clear()
        window.history.replaceState({}, '', CLAIM)
    })

    it('in the app: signs up inside the app, keeps the inviter and comes back to the full claim link', () => {
        jest.mocked(isCapacitor).mockReturnValue(true)
        start()

        const url = new URL(mockPush.mock.calls[0][0], 'https://localhost')
        expect(mockPush.mock.calls[0][0]).toMatch(/^\/setup\?/)
        expect(url.searchParams.get('redirect_uri')).toBe(CLAIM)
        expect(readInviteCode().toLowerCase()).toContain('alice')
    })

    it('on the web: opens the invite page and never puts the claim password in its address', () => {
        jest.mocked(isCapacitor).mockReturnValue(false)
        start()

        expect(mockPush.mock.calls[0][0]).toContain('/invite?code=')
        expect(mockPush.mock.calls[0][0]).not.toContain('secret')
    })
})
