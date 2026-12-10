import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import type { AttResult } from '@/utils/ios-attribution'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import posthog from 'posthog-js'
import { ATT_PROMPTED_STORAGE_KEY, ATT_SYNCED_STORAGE_KEY, IosAttPrompt } from '../IosAttPrompt'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const mockedCapture = posthog.capture as jest.MockedFunction<typeof posthog.capture>

const store = new Map<string, string>()
const mockSupportsIos = jest.fn(() => true)
const mockRegionEnabled = jest.fn(async () => true)
const mockGetAdMeasurement = jest.fn<Promise<{ enabled: boolean; available: boolean }>, [string]>(async () => ({
    enabled: true,
    available: true,
}))
const mockPersistAtt = jest.fn()
const mockGetAttStatus = jest.fn<Promise<AttResult>, []>(async () => ({ status: 'not_determined' }))
const mockRequestAtt = jest.fn<Promise<AttResult>, []>(async () => ({
    status: 'authorized',
    idfa: '38400000-8cf0-11bd-b23e-10b96e40000d',
}))
let mockUserId: string | undefined = 'user-123'
let appStateListeners: Array<(state: { isActive: boolean }) => void> = []

jest.mock('@capacitor/preferences', () => ({
    Preferences: {
        get: jest.fn(async ({ key }: { key: string }) => ({ value: store.get(key) ?? null })),
        set: jest.fn(async ({ key, value }: { key: string; value: string }) => void store.set(key, value)),
    },
}))

jest.mock('@capacitor/app', () => ({
    App: {
        addListener: jest.fn(async (_event: string, listener: (state: { isActive: boolean }) => void) => {
            appStateListeners.push(listener)
            return {
                remove: jest.fn(async () => {
                    appStateListeners = appStateListeners.filter((fn) => fn !== listener)
                }),
            }
        }),
    },
}))

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockUserId ? { user: { userId: mockUserId } } : null }),
}))

jest.mock('@/services/ad-measurement', () => ({
    supportsIosAdMeasurement: () => mockSupportsIos(),
    isAdMeasurementRegionEnabled: () => mockRegionEnabled(),
    getAdMeasurement: (userId: string) => mockGetAdMeasurement(userId),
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
        tertiaryCta,
        preventClose,
        hideModalCloseButton,
        onClose,
    }: {
        visible: boolean
        title: string
        description: string
        ctas?: Array<{ text: string; onClick: () => void }>
        tertiaryCta?: { text: string; onClick?: () => void }
        preventClose?: boolean
        hideModalCloseButton?: boolean
        onClose: () => void
    }) =>
        visible ? (
            <div
                data-testid="ios-att-preprompt-modal"
                data-prevent-close={String(!!preventClose)}
                data-hide-close-button={String(!!hideModalCloseButton)}
            >
                <button data-testid="modal-close" onClick={onClose} />
                <h2>{title}</h2>
                <p>{description}</p>
                <div data-testid="modal-ctas">
                    {(ctas ?? []).map((cta) => (
                        <button key={cta.text} onClick={cta.onClick}>
                            {cta.text}
                        </button>
                    ))}
                </div>
                {tertiaryCta && (
                    <button data-testid="modal-tertiary-cta" onClick={tertiaryCta.onClick}>
                        {tertiaryCta.text}
                    </button>
                )}
            </div>
        ) : null,
}))

const IDFA = '38400000-8cf0-11bd-b23e-10b96e40000d'

describe('IosAttPrompt', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        store.clear()
        appStateListeners = []
        mockUserId = 'user-123'
        mockSupportsIos.mockReturnValue(true)
        mockRegionEnabled.mockResolvedValue(true)
        mockGetAdMeasurement.mockResolvedValue({ enabled: true, available: true })
        mockPersistAtt.mockResolvedValue({ enabled: true, available: true })
        mockGetAttStatus.mockResolvedValue({ status: 'not_determined' })
        mockRequestAtt.mockResolvedValue({
            status: 'authorized',
            idfa: IDFA,
        })
    })

    test('shows a 1-step pre-prompt whose only action, Continue, triggers system ATT (Apple 5.1.1(iv))', async () => {
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
        })

        const ctas = screen.getByTestId('modal-ctas').querySelectorAll('button')
        expect(ctas).toHaveLength(1)
        expect(ctas[0]).toHaveTextContent('Continue')
        expect(screen.queryByTestId('modal-tertiary-cta')).not.toBeInTheDocument()
        expect(screen.queryByText('Not now')).not.toBeInTheDocument()
        // No close button, backdrop, Escape or back dismissal.
        const modal = screen.getByTestId('ios-att-preprompt-modal')
        expect(modal).toHaveAttribute('data-prevent-close', 'true')
        expect(modal).toHaveAttribute('data-hide-close-button', 'true')

        fireEvent.click(screen.getByText('Continue'))

        await waitFor(() => {
            expect(mockRequestAtt).toHaveBeenCalledTimes(1)
            expect(mockPersistAtt).toHaveBeenCalledWith('user-123', {
                status: 'authorized',
                idfa: IDFA,
            })
        })
        expect(store.get(ATT_PROMPTED_STORAGE_KEY)).toBe('true')
        expect(JSON.parse(store.get(ATT_SYNCED_STORAGE_KEY) ?? '{}')).toEqual({
            'user-123': `authorized:${IDFA}`,
        })
        expect(mockedCapture.mock.calls).toEqual([
            [ANALYTICS_EVENTS.IOS_ATT_PREPROMPT_SHOWN],
            [ANALYTICS_EVENTS.IOS_ATT_PREPROMPT_ACTION, { action: 'continue' }],
            [ANALYTICS_EVENTS.IOS_ATT_OS_RESULT, { status: 'authorized' }],
        ])
        const serializedCalls = JSON.stringify(mockedCapture.mock.calls).toLowerCase()
        expect(serializedCalls).not.toContain('idfa')
        expect(serializedCalls).not.toContain(IDFA.toLowerCase())
    })

    test('gates off in EU/EEA/UK when region is disabled', async () => {
        mockRegionEnabled.mockResolvedValue(false)
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockRegionEnabled).toHaveBeenCalledTimes(1)
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        expect(mockRequestAtt).not.toHaveBeenCalled()
        expect(mockPersistAtt).not.toHaveBeenCalled()
        expect(mockedCapture).not.toHaveBeenCalled()
    })

    test('never sends existing authorized status or IDFA when region is disabled', async () => {
        mockGetAttStatus.mockResolvedValue({ status: 'authorized', idfa: IDFA })
        mockRegionEnabled.mockResolvedValue(false)

        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockRegionEnabled).toHaveBeenCalledTimes(1)
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        expect(mockPersistAtt).not.toHaveBeenCalled()
        expect(store.get(ATT_SYNCED_STORAGE_KEY)).toBeUndefined()
    })

    test('reconciles iOS Settings revocation on foreground even after pre-prompt marker is set', async () => {
        store.set(ATT_PROMPTED_STORAGE_KEY, 'true')
        store.set(ATT_SYNCED_STORAGE_KEY, JSON.stringify({ 'user-123': `authorized:${IDFA}` }))
        mockGetAttStatus.mockResolvedValue({ status: 'authorized', idfa: IDFA })

        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockGetAttStatus).toHaveBeenCalledTimes(1)
            expect(appStateListeners).toHaveLength(1)
        })
        // Already synced with matching (userId, status, idfa) -> no redundant PUT.
        expect(mockPersistAtt).not.toHaveBeenCalled()

        // User turns tracking OFF in iOS Settings and returns to the app.
        mockGetAttStatus.mockResolvedValue({ status: 'denied' })
        await act(async () => {
            appStateListeners[0]({ isActive: true })
        })

        await waitFor(() => {
            expect(mockPersistAtt).toHaveBeenCalledWith('user-123', { status: 'denied' })
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        expect(JSON.parse(store.get(ATT_SYNCED_STORAGE_KEY) ?? '{}')).toEqual({
            'user-123': 'denied:',
        })

        // Another foreground with unchanged status does not spam PUTs.
        await act(async () => {
            appStateListeners[0]({ isActive: true })
        })
        expect(mockPersistAtt).toHaveBeenCalledTimes(1)
        expect(mockedCapture).not.toHaveBeenCalled()
    })

    test('reconciles OS status for another account signed in on the same prompted device', async () => {
        store.set(ATT_PROMPTED_STORAGE_KEY, 'true')
        store.set(ATT_SYNCED_STORAGE_KEY, JSON.stringify({ 'user-123': `authorized:${IDFA}` }))
        mockUserId = 'user-456'
        mockGetAttStatus.mockResolvedValue({ status: 'authorized', idfa: IDFA })

        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockRegionEnabled).toHaveBeenCalledTimes(1)
            expect(mockPersistAtt).toHaveBeenCalledWith('user-456', {
                status: 'authorized',
                idfa: IDFA,
            })
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        expect(JSON.parse(store.get(ATT_SYNCED_STORAGE_KEY) ?? '{}')).toEqual({
            'user-123': `authorized:${IDFA}`,
            'user-456': `authorized:${IDFA}`,
        })
    })

    test('retries failed ATT preference write on next launch without re-showing pre-prompt modal', async () => {
        mockPersistAtt.mockResolvedValueOnce(null)
        const { unmount } = render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
        })

        fireEvent.click(screen.getByText('Continue'))

        await waitFor(() => {
            expect(mockPersistAtt).toHaveBeenCalledTimes(1)
        })
        // Prompt marker is set so UI stays one-time, but synced state is NOT recorded after null response.
        expect(store.get(ATT_PROMPTED_STORAGE_KEY)).toBe('true')
        expect(store.get(ATT_SYNCED_STORAGE_KEY)).toBeUndefined()

        unmount()

        // Next Home load with OS now authorized retries persistence silently.
        mockGetAttStatus.mockResolvedValue({ status: 'authorized', idfa: IDFA })
        mockPersistAtt.mockResolvedValueOnce({ enabled: true, available: true })
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockPersistAtt).toHaveBeenCalledTimes(2)
            expect(mockPersistAtt).toHaveBeenLastCalledWith('user-123', {
                status: 'authorized',
                idfa: IDFA,
            })
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        expect(JSON.parse(store.get(ATT_SYNCED_STORAGE_KEY) ?? '{}')).toEqual({
            'user-123': `authorized:${IDFA}`,
        })
    })

    test('silently syncs already-determined denied OS status even in disabled region without sending IDFA', async () => {
        mockGetAttStatus.mockResolvedValue({ status: 'denied' })
        mockRegionEnabled.mockResolvedValue(false)
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockPersistAtt).toHaveBeenCalledWith('user-123', { status: 'denied' })
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        expect(store.get(ATT_PROMPTED_STORAGE_KEY)).toBe('true')
    })

    test('an onClose from the modal neither hides the pre-prompt nor records a status', async () => {
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
        })

        fireEvent.click(screen.getByTestId('modal-close'))

        expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
        expect(mockRequestAtt).not.toHaveBeenCalled()
        expect(mockPersistAtt).not.toHaveBeenCalled()
        expect(store.get(ATT_PROMPTED_STORAGE_KEY)).toBeUndefined()
        expect(mockedCapture.mock.calls).toEqual([[ANALYTICS_EVENTS.IOS_ATT_PREPROMPT_SHOWN]])
    })

    test('closes an open pre-prompt on foreground when region becomes disabled', async () => {
        mockRegionEnabled.mockResolvedValueOnce(true)
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
            expect(appStateListeners).toHaveLength(1)
        })

        mockRegionEnabled.mockResolvedValue(false)
        await act(async () => {
            appStateListeners[0]({ isActive: true })
        })

        await waitFor(() => {
            expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        })
        expect(mockRequestAtt).not.toHaveBeenCalled()
        expect(mockPersistAtt).not.toHaveBeenCalled()
    })

    test('closes an open pre-prompt and refuses to request ATT or send IDFA if region becomes disabled before Continue', async () => {
        mockRegionEnabled.mockResolvedValueOnce(true)
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
        })

        // Region turns off before the user taps Continue.
        mockRegionEnabled.mockResolvedValue(false)
        fireEvent.click(screen.getByText('Continue'))

        await waitFor(() => {
            expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        })
        expect(mockRequestAtt).not.toHaveBeenCalled()
        expect(mockPersistAtt).not.toHaveBeenCalled()
        expect(store.get(ATT_PROMPTED_STORAGE_KEY)).toBeUndefined()
        expect(store.get(ATT_SYNCED_STORAGE_KEY)).toBeUndefined()
    })

    test('does not send IDFA if region becomes disabled while the system ATT dialog is open', async () => {
        mockRegionEnabled.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false)
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
        })

        fireEvent.click(screen.getByText('Continue'))

        await waitFor(() => {
            expect(mockRequestAtt).toHaveBeenCalledTimes(1)
            expect(mockRegionEnabled).toHaveBeenCalledTimes(3)
        })
        expect(mockPersistAtt).not.toHaveBeenCalled()
        expect(store.get(ATT_SYNCED_STORAGE_KEY)).toBeUndefined()
    })

    test('does not mark authorized ATT as synced when API returns HTTP 200 enabled=false, and retries on foreground', async () => {
        mockPersistAtt.mockResolvedValueOnce({ enabled: false, available: false })
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
            expect(appStateListeners).toHaveLength(1)
        })

        fireEvent.click(screen.getByText('Continue'))

        await waitFor(() => {
            expect(mockPersistAtt).toHaveBeenCalledTimes(1)
            expect(mockPersistAtt).toHaveBeenCalledWith('user-123', {
                status: 'authorized',
                idfa: IDFA,
            })
        })
        // Prompt stays one-time, but refused opt-in must NOT be recorded as synced.
        expect(store.get(ATT_PROMPTED_STORAGE_KEY)).toBe('true')
        expect(store.get(ATT_SYNCED_STORAGE_KEY)).toBeUndefined()

        // Later foreground once install is eligible retries and records synced when server confirms enabled: true.
        mockGetAttStatus.mockResolvedValue({ status: 'authorized', idfa: IDFA })
        mockPersistAtt.mockResolvedValueOnce({ enabled: true, available: true })
        await act(async () => {
            appStateListeners[0]({ isActive: true })
        })

        await waitFor(() => {
            expect(mockPersistAtt).toHaveBeenCalledTimes(2)
            expect(mockPersistAtt).toHaveBeenLastCalledWith('user-123', {
                status: 'authorized',
                idfa: IDFA,
            })
        })
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
        expect(JSON.parse(store.get(ATT_SYNCED_STORAGE_KEY) ?? '{}')).toEqual({
            'user-123': `authorized:${IDFA}`,
        })
    })

    test('fires ios_att_preprompt_shown once even if foreground/online reconcile repeats while modal is open', async () => {
        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
            expect(appStateListeners).toHaveLength(1)
        })

        await act(async () => {
            appStateListeners[0]({ isActive: true })
            window.dispatchEvent(new Event('online'))
        })

        await waitFor(() => {
            expect(mockGetAttStatus.mock.calls.length).toBeGreaterThanOrEqual(2)
        })

        expect(mockedCapture.mock.calls).toEqual([[ANALYTICS_EVENTS.IOS_ATT_PREPROMPT_SHOWN]])
    })

    test.each(['denied', 'restricted', 'not_determined'] as const)(
        'captures ios_att_os_result for %s OS status without leaking idfa',
        async (status) => {
            mockRequestAtt.mockResolvedValueOnce({ status })
            render(<IosAttPrompt />)

            await waitFor(() => {
                expect(screen.getByTestId('ios-att-preprompt-modal')).toBeInTheDocument()
            })

            fireEvent.click(screen.getByText('Continue'))

            await waitFor(() => {
                expect(mockPersistAtt).toHaveBeenCalledWith('user-123', { status })
            })
            expect(mockedCapture.mock.calls).toEqual([
                [ANALYTICS_EVENTS.IOS_ATT_PREPROMPT_SHOWN],
                [ANALYTICS_EVENTS.IOS_ATT_PREPROMPT_ACTION, { action: 'continue' }],
                [ANALYTICS_EVENTS.IOS_ATT_OS_RESULT, { status }],
            ])
            expect(JSON.stringify(mockedCapture.mock.calls).toLowerCase()).not.toContain('idfa')
        }
    )

    test('passive ATT reconciliation never re-enables an account that opted out in Settings', async () => {
        mockGetAttStatus.mockResolvedValue({ status: 'authorized', idfa: IDFA })
        mockGetAdMeasurement.mockResolvedValue({ enabled: false, available: true })

        render(<IosAttPrompt />)

        await waitFor(() => {
            expect(mockGetAdMeasurement).toHaveBeenCalledWith('user-123')
            expect(JSON.parse(store.get(ATT_SYNCED_STORAGE_KEY) ?? '{}')).toEqual({
                'user-123': `authorized:${IDFA}`,
            })
        })
        expect(mockPersistAtt).not.toHaveBeenCalled()
        expect(screen.queryByTestId('ios-att-preprompt-modal')).not.toBeInTheDocument()
    })
})
