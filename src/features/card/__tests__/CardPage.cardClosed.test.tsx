/** @jest-environment jsdom */
/**
 * The page with its real flow, state rules and query cache: `GET /card` also reports the region as closed for a
 * document that opens no card, so a cached answer must not outlive the check that replaced the document.
 */
import React from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { IntlWrapper } from '@/test-utils/intl'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import { cardApi } from '@/services/card'
import { rainApi } from '@/services/rain'
import { CardPage } from '../CardPage'

let mockUserId = 'user-1'
let mockPlanReason: string | undefined
let mockKycOptions: { onKycSuccess?: () => void } = {}
const mockFetchUser = jest.fn()
const mockCapabilities = () =>
    withFeatureReport(
        { rails: [], nextActions: [] },
        { identity: { status: 'verified' }, planReasons: { rain: mockPlanReason } }
    )

jest.mock('next/navigation', () => ({
    notFound: jest.fn(),
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    usePathname: () => '/card',
}))
jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => <img alt={String(props.alt ?? '')} />,
}))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/services/card', () => ({ cardApi: { getInfo: jest.fn() } }))
jest.mock('@/services/rain', () => ({ rainApi: { applyForCard: jest.fn(), getCardApplyReadiness: jest.fn() } }))
jest.mock('@/context/authContext', () => {
    const useAuth = () => ({
        user: {
            accounts: [],
            user: { userId: mockUserId },
            identityVerification: { status: 'verified', oneShot: true },
            capabilities: mockCapabilities(),
        },
        fetchUser: mockFetchUser,
    })
    return { useAuth, useOptionalAuth: () => null }
})
jest.mock('@/hooks/useRainCardOverview', () => ({
    RAIN_CARD_OVERVIEW_QUERY_KEY: 'rain-card-overview',
    useRainCardOverview: () => ({
        overview: { status: { hasApplication: false }, cards: [] },
        isLoading: false,
        error: null,
    }),
}))
jest.mock('@/app/actions/sumsub', () => ({ initiateSelfHealResubmission: jest.fn(), startKycAction: jest.fn() }))
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ balance: 100n, hasSufficientSpendableBalance: () => true }),
}))
jest.mock('@/hooks/wallet/useRainFunding', () => ({ useRainFunding: () => ({ grant: jest.fn() }) }))
jest.mock('@/hooks/wallet/useGrantSessionKey', () => ({
    useGrantSessionKey: () => ({ serializeGrant: jest.fn() }),
}))
jest.mock('@/hooks/useCardFundingAccess', () => ({
    fundingAccessQueryKey: () => ['card-funding-access'],
    useCardFundingAccess: () => ({ data: undefined, isLoading: false, error: null, refetch: jest.fn() }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: mockCapabilities(),
        railsForProvider: () => [],
        nextActionsForRail: () => [],
        isLoading: false,
    }),
}))
jest.mock('@/features/paperwork-verification/useKycFeatureActivation', () => ({
    useKycFeatureActivation: () => ({ allowed: true, activate: async () => true }),
}))
jest.mock('@/hooks/useHostedVerification', () => ({ useHostedVerification: () => ({ start: jest.fn(), error: null }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/hooks/useSumsubReloadResume', () => ({ useSumsubReloadResume: jest.fn() }))
jest.mock('@/hooks/useZeroDev', () => ({ useZeroDev: () => ({ address: '0xA' }) }))
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({ address: '0xA', isKernelClientReady: true }),
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: (options: { onKycSuccess?: () => void }) => {
        mockKycOptions = options
        return { handleStartAction: jest.fn(), blockIfFinal: () => false, error: null, isTerminalError: false }
    },
}))
jest.mock('@/hooks/useNotifications', () => ({ offerPushPrompt: jest.fn() }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({ SumsubKycWrapper: () => null }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Card/YourCardScreen', () => ({ __esModule: true, default: () => null }))
jest.mock('../components/CardClosedScreen', () => ({ CardClosedScreen: () => <div>card closed</div> }))
jest.mock('../components/CardAcquisitionScreen', () => ({
    CardAcquisitionScreen: ({ onApply }: { onApply?: () => void }) => <button onClick={onApply}>apply</button>,
    CardMilestoneScreen: () => null,
}))

const REGION = "Cards aren't available in this region yet"
const mockGetInfo = cardApi.getInfo as jest.Mock
const mockApply = rainApi.applyForCard as jest.Mock

const renderPage = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const page = () => (
        <QueryClientProvider client={client}>
            <IntlWrapper>
                <CardPage />
            </IntlWrapper>
        </QueryClientProvider>
    )
    const view = render(page())
    return { rerender: () => view.rerender(page()) }
}

beforeEach(() => {
    jest.clearAllMocks()
    mockGetInfo.mockReset()
    mockUserId = 'user-1'
    mockPlanReason = undefined
    window.localStorage.clear()
})

it('a passed ID check opens the card, with no region screen while the new answer loads', async () => {
    mockPlanReason = 'document_country_closed'
    mockGetInfo.mockResolvedValueOnce({ isEligible: false, geoProhibited: true })
    const { rerender } = renderPage()
    expect(await screen.findByText('card closed')).toBeInTheDocument()

    let answer!: (info: unknown) => void
    mockGetInfo.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    mockPlanReason = undefined
    act(() => mockKycOptions.onKycSuccess?.())
    rerender()
    expect(screen.queryByText(REGION)).not.toBeInTheDocument()
    expect(mockGetInfo).toHaveBeenCalledTimes(2)

    await act(async () => answer({ isEligible: true, geoProhibited: false }))
    expect(await screen.findByText('apply')).toBeInTheDocument()
    expect(screen.queryByText(REGION)).not.toBeInTheDocument()
})

it('the closed answer of one account never shows on the next one', async () => {
    mockGetInfo.mockResolvedValue({ isEligible: true, geoProhibited: false })
    mockApply.mockResolvedValue({ status: 'geo-blocked', reason: 'document_country_closed', message: 'no' })
    const { rerender } = renderPage()
    await act(async () => (await screen.findByText('apply')).click())
    await waitFor(() => expect(screen.getByText('card closed')).toBeInTheDocument())

    mockUserId = 'user-2'
    rerender()
    expect(await screen.findByText('apply')).toBeInTheDocument()
    expect(screen.queryByText('card closed')).not.toBeInTheDocument()
})
