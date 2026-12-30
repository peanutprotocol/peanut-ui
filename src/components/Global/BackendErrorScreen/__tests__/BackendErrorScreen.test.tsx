import React from 'react'
import { render, screen } from '@testing-library/react'
import posthog from 'posthog-js'
import { IntlWrapper } from '@/test-utils/intl'
import BackendErrorScreen from '@/components/Global/BackendErrorScreen'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ logoutUser: jest.fn(), isLoggingOut: false }) }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))

const renderScreen = (reason: 'timeout' | 'fetch_error') =>
    render(
        <IntlWrapper>
            <BackendErrorScreen reason={reason} />
        </IntlWrapper>
    )

describe('BackendErrorScreen', () => {
    beforeEach(() => jest.clearAllMocks())

    it('a timed-out load asks to check the connection and blames no server', () => {
        renderScreen('timeout')

        expect(screen.getByRole('heading', { name: 'This is taking longer than usual' })).toBeInTheDocument()
        expect(screen.getByText('Check your internet connection and try again.')).toBeInTheDocument()
        expect(screen.queryByText(/servers/)).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Try again' })).toHaveClass('w-full')
        expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
        expect(posthog.capture).toHaveBeenCalledWith('backend_error_shown', { reason: 'timeout' })
    })

    it('a request that fails after the timeout keeps the first text and sends one event', () => {
        const { rerender } = renderScreen('timeout')

        rerender(
            <IntlWrapper>
                <BackendErrorScreen reason="fetch_error" />
            </IntlWrapper>
        )

        expect(screen.getByRole('heading', { name: 'This is taking longer than usual' })).toBeInTheDocument()
        expect(posthog.capture).toHaveBeenCalledTimes(1)
    })

    it('a failed request keeps the server text', () => {
        renderScreen('fetch_error')

        expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
        expect(screen.getByText("We're having trouble connecting to our servers.")).toBeInTheDocument()
        expect(posthog.capture).toHaveBeenCalledWith('backend_error_shown', { reason: 'fetch_error' })
    })
})
