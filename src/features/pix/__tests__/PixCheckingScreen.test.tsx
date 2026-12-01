/** @jest-environment jsdom */
import { act, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'

const mockOpenSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))

import { PIX_CHECK_SLOW_MS, PixCheckingScreen } from '../components/PixCheckingScreen'

// blind QA, release 171 (rafael 53): "Checking verification" spun for 30 s with no way out
describe('PixCheckingScreen', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        mockOpenSupport.mockClear()
    })
    afterEach(() => jest.useRealTimers())

    const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms))

    it('checks first, then says it is slow with a retry and support', () => {
        const onRetry = jest.fn()
        renderWithIntl(<PixCheckingScreen title="Add money" onBack={jest.fn()} onRetry={onRetry} />)
        expect(screen.getByText(en.loadingStates.gettingKycStatus)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: en.common.tryAgain })).toBeNull()

        wait(PIX_CHECK_SLOW_MS)
        expect(screen.getByText(en.pix.setup.slowTitle)).toBeInTheDocument()
        expect(screen.getByText(en.pix.setup.slowDescription)).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: en.common.contactSupport }))
        expect(mockOpenSupport).toHaveBeenCalledWith(expect.stringContaining('u1'))

        fireEvent.click(screen.getByRole('button', { name: en.common.tryAgain }))
        expect(onRetry).toHaveBeenCalledTimes(1)
        // the retry checks again, and waits its own full time before it says slow again
        expect(screen.getByText(en.loadingStates.gettingKycStatus)).toBeInTheDocument()
        wait(PIX_CHECK_SLOW_MS - 1)
        expect(screen.queryByText(en.pix.setup.slowTitle)).toBeNull()
        wait(1)
        expect(screen.getByText(en.pix.setup.slowTitle)).toBeInTheDocument()
    })
})
