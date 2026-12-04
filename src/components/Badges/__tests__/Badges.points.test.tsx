import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/i18n/app/messages/en.json'
import type { BadgeCatalogEntry } from '@/services/badges'
import type { TierInfo } from '@/services/services.types'
import { Badges } from '../index'

jest.mock('@/utils/capacitor', () => ({
    isIOSNative: jest.fn(() => false),
    isAndroidNative: () => false,
    isCapacitor: () => false,
    isNativeBridge: () => false,
    isAndroidNativeBridge: () => false,
    getPlatform: () => 'web',
}))
jest.mock('@/utils/native-platform', () => {
    const { createNativePlatformMock } = jest.requireActual('@/test-utils/native-platform-mock')
    return createNativePlatformMock()
})

const catalog: BadgeCatalogEntry[] = [
    {
        code: 'TRON',
        name: 'Tron Native',
        description: 'Found on Tron.',
        publicDescription: 'Found on Tron.',
        shareLine: 'I earned it.',
        iconUrl: '/badges/tron.svg',
        unlock: { kind: 'campaign' },
        earnable: true,
    },
]

let mockCatalog: BadgeCatalogEntry[] = catalog
let mockCatalogFails = false
jest.mock('@/services/badges', () => ({
    getBadgeCatalog: () => (mockCatalogFails ? Promise.reject(new Error('down')) : Promise.resolve(mockCatalog)),
}))

const REGULAR: TierInfo = {
    userId: 'u1',
    directPoints: 7_400,
    transitivePoints: 1_800,
    totalPoints: 9_200,
    currentTier: 1,
    nextTierThreshold: 10_000,
    pointsToNextTier: 800,
}
let mockTierInfo: TierInfo | null = REGULAR
jest.mock('@/services/points', () => ({
    pointsApi: { getTierInfo: () => Promise.resolve({ success: !!mockTierInfo, data: mockTierInfo }) },
}))

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'u1', badges: [] } }, fetchUser: jest.fn() }),
}))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title }: { title: string }) => <h1>{title}</h1>,
}))
jest.mock('../BadgeImage', () => ({ BadgeImage: () => null }))

const renderBadges = () =>
    render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <NextIntlClientProvider locale="en" messages={en}>
                <Badges />
            </NextIntlClientProvider>
        </QueryClientProvider>
    )

const capacitor = jest.requireMock('@/utils/capacitor') as { isIOSNative: jest.Mock }

describe('Badges & Points', () => {
    beforeEach(() => {
        mockCatalog = catalog
        mockCatalogFails = false
        mockTierInfo = REGULAR
        capacitor.isIOSNative.mockReturnValue(false)
    })

    it('puts the tier card and "How points work" above the badge grid', async () => {
        renderBadges()

        const card = await screen.findByTestId('points-tier-card')
        const grid = screen.getByLabelText(en.badges.collectionLabel)
        const row = screen.getByTestId('points-how-it-works')

        expect(screen.getByRole('heading', { name: 'Badges & Points' })).toBeInTheDocument()
        expect(within(card).getByText('9.2K points')).toBeInTheDocument()
        expect(card.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(row.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('keeps the points card when there are no badges to show', async () => {
        mockCatalog = []
        renderBadges()

        expect(await screen.findByTestId('points-tier-card')).toBeInTheDocument()
        // under the card the empty state sits where the grid would, not centred
        expect(screen.getByText(en.badges.emptyTitle).closest('.my-auto')).toBeNull()
    })

    it('keeps the points card when the catalog fails to load', async () => {
        mockCatalogFails = true
        renderBadges()

        expect(await screen.findByTestId('points-tier-card')).toBeInTheDocument()
        expect(screen.getByText(en.badges.loadErrorTitle)).toBeInTheDocument()
    })

    it('leaves the card out and keeps the badges when GET /points fails', async () => {
        mockTierInfo = null
        renderBadges()

        expect(await screen.findByLabelText(en.badges.collectionLabel)).toBeInTheDocument()
        expect(screen.queryByTestId('points-tier-card')).not.toBeInTheDocument()
        expect(screen.queryByTestId('points-how-it-works')).not.toBeInTheDocument()
    })

    it('centres a whole-page empty state when there is neither a points card nor a badge', async () => {
        mockTierInfo = null
        mockCatalog = []
        renderBadges()

        const empty = await screen.findByText(en.badges.emptyTitle)
        expect(empty.closest('.my-auto')).not.toBeNull()
    })

    it('opens the "How points work" drawer with the sources, the split and the tiers', async () => {
        renderBadges()

        fireEvent.click(await screen.findByTestId('points-how-it-works'))

        const drawer = await screen.findByTestId('points-explainer')
        const copy = en.badges.points.howItWorks
        expect(within(drawer).getByText(copy.title)).toBeInTheDocument()
        expect(within(drawer).getByText(copy.intro)).toBeInTheDocument()
        expect(within(drawer).getByText(copy.sourceFriends)).toBeInTheDocument()
        expect(within(drawer).getByText(copy.ownActivity)).toBeInTheDocument()
        expect(within(drawer).getByText('7.4K points')).toBeInTheDocument()
        expect(within(drawer).getByText('1.8K points')).toBeInTheDocument()
        expect(within(drawer).getByAltText('Tier 0')).toBeInTheDocument()
        expect(within(drawer).getByText('0 points')).toBeInTheDocument()
        expect(within(drawer).getByText('1,000 points')).toBeInTheDocument()
        expect(within(drawer).getByText('10,000 points')).toBeInTheDocument()
        expect(within(drawer).queryByAltText('Tier 3')).not.toBeInTheDocument()
    })

    it('on iOS the drawer ties no points to friends', async () => {
        capacitor.isIOSNative.mockReturnValue(true)
        renderBadges()

        fireEvent.click(await screen.findByTestId('points-how-it-works'))

        const drawer = await screen.findByTestId('points-explainer')
        expect(within(drawer).getByText(en.badges.iosCopy.points.howItWorks.sourceFriends)).toBeInTheDocument()
        expect(within(drawer).queryByText(en.badges.points.howItWorks.sourceFriends)).not.toBeInTheDocument()
        expect(within(drawer).queryByText(en.badges.points.howItWorks.friends)).not.toBeInTheDocument()
        expect(within(drawer).queryByText('1.8K points')).not.toBeInTheDocument()
    })
})
