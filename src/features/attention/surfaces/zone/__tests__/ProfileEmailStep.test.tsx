/** @jest-environment jsdom */
import React from 'react'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import ProfileEmailStep from '../ProfileEmailStep'

const mockUpdateUser = jest.fn()
const mockFetchUser = jest.fn(async () => {})
const mockOpenSupport = jest.fn()

jest.mock('@/app/actions/users', () => ({
    updateUserById: (...args: unknown[]) => mockUpdateUser(...args),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { userId: 'user-1', email: null } },
        fetchUser: mockFetchUser,
    }),
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => ({ openSupportWithMessage: mockOpenSupport }),
}))
jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
    DrawerContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    DrawerDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}))

describe('ProfileEmailStep', () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it('handles EMAIL_ON_DELETED_ACCOUNT with a Contact support callout and clears it on edit', async () => {
        mockUpdateUser.mockResolvedValue({
            status: 409,
            code: 'EMAIL_ON_DELETED_ACCOUNT',
            error: 'This email is already associated with another account',
        })
        const onComplete = jest.fn()
        const onSkip = jest.fn()
        renderWithIntl(<ProfileEmailStep onComplete={onComplete} onSkip={onSkip} />)

        const input = screen.getByPlaceholderText(en.kyc.provideEmail.emailPlaceholder)
        fireEvent.change(input, { target: { value: 'deleted@mail.com' } })
        fireEvent.click(screen.getByRole('button', { name: en.kyc.provideEmail.save }))

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent(en.setupRedesign.email.deletedAccount)
        expect(mockFetchUser).not.toHaveBeenCalled()
        expect(onComplete).not.toHaveBeenCalled()

        const supportButton = screen.getByRole('button', { name: en.setupRedesign.email.contactSupport })
        fireEvent.click(supportButton)
        expect(mockOpenSupport).toHaveBeenCalledTimes(1)
        expect(mockOpenSupport).toHaveBeenCalledWith(en.stuckBuddy.supportTopics.deletedAccountEmail)
        expect(onSkip).toHaveBeenCalledTimes(1)

        // editing the email clears the deleted-account callout
        fireEvent.change(input, { target: { value: 'other@mail.com' } })
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    })
})
