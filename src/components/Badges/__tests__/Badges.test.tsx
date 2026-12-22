import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider, type AbstractIntlMessages } from 'next-intl'
import { Badges } from '../index'
import en from '@/i18n/app/messages/en.json'
import { loadMessages } from '@/i18n/app/messages'
import type { BadgeCatalogEntry } from '@/services/badges'
import type { AppLocale } from '@/i18n/app/config'

const catalog: BadgeCatalogEntry[] = [
    {
        code: 'CARD_FIRST_SWIPE',
        name: 'First Swipe',
        description: 'You put your card to work.',
        publicDescription: 'They put their card to work.',
        shareLine: 'I earned it.',
        iconUrl: '/badges/happy_card.svg',
        unlock: { kind: 'card_purchase' },
        earnable: true,
    },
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

const mockGetBadgeCatalog = jest.fn((_locale?: string) => Promise.resolve(catalog))
jest.mock('@/services/badges', () => ({ getBadgeCatalog: (locale: string) => mockGetBadgeCatalog(locale) }))

// the points card has its own suite (Badges.points.test.tsx); here GET /points answers nothing
jest.mock('@/services/points', () => ({
    pointsApi: { getTierInfo: () => Promise.resolve({ success: false, data: null }) },
}))

const signedInUser = { user: { badges: [{ code: 'OG_2025_10_12', name: 'OG', earnedAt: '2026-01-01T00:00:00Z' }] } }
let mockAuthUser: typeof signedInUser | null = signedInUser
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: mockAuthUser, fetchUser: jest.fn() }),
}))

jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('../BadgeImage', () => ({ BadgeImage: () => null }))

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const tree = (queryClient: QueryClient, locale: AppLocale, messages: AbstractIntlMessages = en) => (
    <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale={locale} messages={messages}>
            <Badges />
        </NextIntlClientProvider>
    </QueryClientProvider>
)

function renderBadges() {
    return render(tree(client(), 'en'))
}

describe('Badges gallery', () => {
    afterEach(() => {
        mockAuthUser = signedInUser
    })

    it('ends the grid with one mystery tile, after the earned and earnable badges', async () => {
        renderBadges()

        const grid = await screen.findByLabelText(en.badges.collectionLabel)
        const tiles = Array.from(grid.children)

        expect(within(grid).getAllByText(en.badges.mystery.title)).toHaveLength(1)
        expect(tiles).toHaveLength(4)
        expect(tiles[0]).toHaveTextContent('OG')
        expect(tiles[3]).toHaveTextContent(en.badges.mystery.title)
        expect(tiles[3]).toHaveTextContent(en.badges.mystery.description)
        // a hint, not something to earn: nothing to press
        expect(within(tiles[3] as HTMLElement).queryByRole('button')).toBeNull()
        expect(tiles[3].tagName).not.toBe('BUTTON')
    })

    it.each<[AppLocale, number, string]>([
        ['en', 1000, 'Spend $1,000 with the Peanut Card.'],
        ['en', 10_000, 'Spend $10,000 with the Peanut Card.'],
        ['es-419', 1000, 'Gasta USD 1.000 con la Peanut Card.'],
        ['es-419', 10_000, 'Gasta USD 10.000 con la Peanut Card.'],
        ['es-AR', 10_000, 'Gastá USD 10.000 con la Peanut Card.'],
        ['pt-BR', 10_000, 'Gaste US$ 10.000 com o Peanut Card.'],
        ['zh-Hans', 10_000, '使用 Peanut Card 消费 $10,000。'],
    ])('%s: a locked card spend badge groups the digits of %i', async (locale, targetUsd, text) => {
        const badge = { ...catalog[0], name: 'Spend badge', unlock: { kind: 'card_spend' as const, targetUsd } }
        mockGetBadgeCatalog.mockResolvedValueOnce([badge])
        render(tree(client(), locale, await loadMessages(locale)))

        fireEvent.click(await screen.findByRole('button', { name: /^Spend badge/ }))

        expect(await screen.findByText(text)).toBeInTheDocument()
    })

    it('refetches the api-localized catalog after a language switch', async () => {
        mockGetBadgeCatalog.mockClear()
        const queryClient = client()
        const { rerender } = render(tree(queryClient, 'en'))
        await screen.findByLabelText(en.badges.collectionLabel)
        expect(mockGetBadgeCatalog).toHaveBeenCalledTimes(1)
        // each cache key asks for its own language, so a cold-start fetch can
        // never cache the stored-locale copy under the wrong key
        expect(mockGetBadgeCatalog).toHaveBeenLastCalledWith('en')

        rerender(tree(queryClient, 'es-419'))

        await waitFor(() => expect(mockGetBadgeCatalog).toHaveBeenCalledTimes(2))
        expect(mockGetBadgeCatalog).toHaveBeenLastCalledWith('es-419')
    })

    it('ends the loader without a user: both queries stay disabled, so nothing is loading', async () => {
        mockAuthUser = null
        mockGetBadgeCatalog.mockClear()
        renderBadges()

        expect(await screen.findByText(en.badges.emptyTitle)).toBeInTheDocument()
        expect(screen.queryByRole('status')).toBeNull()
        expect(screen.queryByTestId('points-how-it-works')).toBeNull()
        expect(mockGetBadgeCatalog).not.toHaveBeenCalled()
    })
})
