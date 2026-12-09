import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ATT_PROMPTED_STORAGE_KEY, IosAttPrompt } from '../IosAttPrompt'

const store = new Map<string, string>()
const mockSupportsIos = jest.fn(() => true)
const mockRegionEnabled = jest.fn(async () => true)
const mockPersistAtt = jest.fn()
const mockGetAttStatus = jest.fn(async () => ({ status: 'not_determined' as const }))
const mockRequestAtt = jest.fn(async () => ({
    status: 'authorized' as const,
    idfa: '38400000-8cf0-11bd-b23e-10b96e40000d',
}))
let mockUserId: string | undefined = 'user-123'

jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: jest.fn(async ({ key }: { key: string }) => ({ value: store.get(key) ?? null })),
        set: jest.fn(async ({ key, value }: { key: string; value: string }) => void store.set(key, value)),
    },
}))

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockUserId ? { user: { userId: mockUserId } } : null }),
}))

jest.mock('@/services/ad-measurement', () => ({
    supportsIosAdMeasurement: () => mockSupportsIos(),
    isAdMeasurementRegionEnabled: () => mockRegionEnabled(),
    persistIosAttPreference: (userId: string, result: unknown) => mockPersistAtt(userId, result),
}))

jest.mock('@/utils/ios-attribution', () => ({
    getTrackingAuthorizationStatus: () => mockGetAttStatus(),
    requestTrackingAuthorization: () => mockRequestAtt(),
}))

jest.mock('@/components/Global/ActionModal', () => ({
    __esModule: true,
    default: ({
        visible,
        title,
        description,
        ctas,
    }: {
        visible: boolean
        title: string
        description: string
        ctas: Array<{ text: string; onClick: () => void }>
    }) =>
        visible ? (
            <div data-testid="ios-att-preprompt-modal">
                <h2>{title}</h2>
                <p>{description}</p>
                {ctas.map((cta) => (
                    <button key={cta.text} onClick={cta.onClick}>
                        {cta.text}
                    </button>
                ))}
            </div>
        ) : null,
}))

describe('IosAttPrompt', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        store.clear()
        mockUserId = 'user-123'
        mockSupportsIos.mockReturnValue(true)
        mockRegionEnabled.mockResolvedValue(true)
        mockGetAttStatus.mockResolvedValue({ status: 'not_determined' })
        mockRequestAtt.mockResolvedValue({
            status: 'authorized',
            idfa: '38400000-8cf0-11bd-b23e-10b96e40000d',
        })
    })

    test('shows 1-step pre-prompt on eligible iOS Home load and triggers system ATT on Continue', async () => {
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
        })

        fireEvent.click(screen.getByText('Continue'))

        await waitFor(() => {
            expect(mockRequestAtt).toHaveBeenCalledTimes(1)
            expect(mockPersistAtt).toHaveBeenCalledWith('user-123', {
                status: 'authorized',
                idfa: '38400000-8cf0-11bd-b23e-10b96e40000d',
            })
        })
        expect(store.get(ATT_PROMPTED_STORAGE_KEY)).toBe('true')
    })

    test('gates off in EU/EEA/UK when region is disabled', async () => {
        mockRegionEnabled.mockResolvedValue(false)
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockRegionEnabled).toHaveBeenCalledTimes(1)
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        expect(mockRequestAtt).not.toHaveBeenCalled()
    })

    test('does not show again once prompted on this install', async () => {
        store.set(ATT_PROMPTED_STORAGE_KEY, 'true')
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockGetAttStatus).not.toHaveBeenCalled()
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
    })

    test('silently syncs already-determined OS status without showing modal', async () => {
        mockGetAttStatus.mockResolvedValue({ status: 'denied' } as never)
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockPersistAtt).toHaveBeenCalledWith('user-123', { status: 'denied' })
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        expect(store.get(ATT_PROMPTED_STORAGE_KEY)).toBe('true')
    })

    test('records not_determined without firing system dialog when user taps Not now', async () => {
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
        })

        fireEvent.click(screen.getByText('Not now'))

        await waitFor(() => {
            expect(mockPersistAtt).toHaveBeenCalledWith('user-123', { status: 'not_determined' })
        })
        expect(mockRequestAtt).not.toHaveBeenCalled()
        expect(store.get(ATT_PROMPTED_STORAGE_KEY)).toBe('true')
    })
})
