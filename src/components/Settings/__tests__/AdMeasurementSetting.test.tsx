import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { AdMeasurementSetting } from '../AdMeasurementSetting'

const mockGet = jest.fn()
const mockSet = jest.fn()
const mockInstall = jest.fn()
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-a' } } }) }))
jest.mock('@/hooks/useSessionFence', () => ({ useSessionFence: () => () => ({ current: () => true }) }))
jest.mock('@/services/x-app-measurement', () => ({
    getAdMeasurement: (...args: unknown[]) => mockGet(...args),
    setAdMeasurement: (...args: unknown[]) => mockSet(...args),
    startXAppMeasurement: () => mockInstall(),
    supportsXAppMeasurement: () => true,
}))
beforeEach(() => {
    jest.clearAllMocks()
    mockGet.mockResolvedValue(true)
    mockInstall.mockResolvedValue('install-a')
    mockSet.mockResolvedValue(false)
})

it('leaves sharing visibly on until the server confirms the withdrawal', async () => {
    let finish!: (value: boolean) => void
    mockSet.mockReturnValue(
        new Promise((resolve) => {
            finish = resolve
        })
    )
    renderWithIntl(<AdMeasurementSetting />)
    const toggle = await screen.findByRole('switch', { name: 'Share app activity with X' })
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(toggle).toBeDisabled()
    finish(false)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
    expect(mockSet).toHaveBeenCalledWith('user-a', false)
})

it('reports a failed save and lets the user retry', async () => {
    mockSet.mockRejectedValueOnce(new Error('offline'))
    renderWithIntl(<AdMeasurementSetting />)
    const toggle = await screen.findByRole('switch')
    fireEvent.click(toggle)
    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t save your choice')
    expect(toggle).toBeEnabled()
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
})

it('keeps withdrawal available when the rollout or country gate is closed', async () => {
    mockInstall.mockResolvedValue(null)
    renderWithIntl(<AdMeasurementSetting />)
    const toggle = await screen.findByRole('switch')
    expect(toggle).toBeEnabled()
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
    expect(toggle).toBeDisabled()
})
