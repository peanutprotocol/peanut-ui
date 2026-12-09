import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { AdMeasurementSetting } from '../AdMeasurementSetting'

const mockGet = jest.fn()
const mockSet = jest.fn()
const mockIsIOSNative = jest.fn(() => false)
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-a' } } }) }))
jest.mock('@/utils/capacitor', () => ({
    isIOSNative: () => mockIsIOSNative(),
}))
jest.mock('@/services/ad-measurement', () => ({
    getAdMeasurement: (...args: unknown[]) => mockGet(...args),
    setAdMeasurement: (...args: unknown[]) => mockSet(...args),
}))
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
beforeEach(() => {
    jest.clearAllMocks()
    mockIsIOSNative.mockReturnValue(false)
})

it.each([
    ['a switch that cannot work', () => mockGet.mockResolvedValue({ enabled: false, available: false })],
    ['an API without the route', () => mockGet.mockRejectedValue(new Error('404'))],
])('shows nothing for %s', async (_name, arrange) => {
    arrange()
    renderWithIntl(<AdMeasurementSetting />)
    await act(flush)
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
})

it('lets an enrolled account opt out where it cannot opt back in', async () => {
    mockGet.mockResolvedValue({ enabled: true, available: false })
    let finish!: (value: object) => void
    mockSet.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    renderWithIntl(<AdMeasurementSetting />)
    const toggle = await screen.findByRole('switch', { name: 'Ad measurement' })
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(toggle).toBeDisabled()
    finish({ enabled: false, available: false })
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
    expect(toggle).toBeDisabled()
    expect(mockSet).toHaveBeenCalledWith('user-a', false)
})

it('shows a refused opt-in as the state, not as a failed save', async () => {
    mockGet.mockResolvedValue({ enabled: false, available: true })
    mockSet.mockResolvedValue({ enabled: false, available: false })
    renderWithIntl(<AdMeasurementSetting />)
    const toggle = await screen.findByRole('switch')
    fireEvent.click(toggle)
    await act(flush)
    expect(toggle).toBeDisabled()
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByRole('alert')).toBeNull()
})

it('reports a failed save and lets the user retry', async () => {
    mockGet.mockResolvedValue({ enabled: true, available: true })
    mockSet.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ enabled: false, available: true })
    renderWithIntl(<AdMeasurementSetting />)
    const toggle = await screen.findByRole('switch')
    fireEvent.click(toggle)
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t save your choice')
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
    expect(toggle).toBeEnabled()
    expect(screen.queryByRole('alert')).toBeNull()
})

it('hides the switch on iOS native when disabled even if server says available', async () => {
    mockIsIOSNative.mockReturnValue(true)
    mockGet.mockResolvedValue({ enabled: false, available: true })
    renderWithIntl(<AdMeasurementSetting />)
    await act(flush)
    expect(screen.queryByRole('switch')).toBeNull()
})

it('allows opt-out on iOS native when already enabled, then disables re-enabling', async () => {
    mockIsIOSNative.mockReturnValue(true)
    mockGet.mockResolvedValue({ enabled: true, available: true })
    mockSet.mockResolvedValue({ enabled: false, available: false })
    renderWithIntl(<AdMeasurementSetting />)
    const toggle = await screen.findByRole('switch', { name: 'Ad measurement' })
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
    expect(toggle).toBeDisabled()
    expect(mockSet).toHaveBeenCalledWith('user-a', false)
})
