/**
 * TASK-25833 item 12: Home's rewards card names the balance, in every locale, and returns 7 days after a close.
 * A tap opens Rewards and keeps the card. On iOS it follows the rewards screen's gate (REFERRAL_V3_IOS_SHOWS_MONEY).
 */
import type { ComponentType, ReactNode } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/i18n/app/messages/en.json'
import es419 from '@/i18n/app/messages/es-419.json'
import esAR from '@/i18n/app/messages/es-AR.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import { deepMerge, type DeepPartial } from '@/i18n/app/deep-merge'
import { isSilenced } from '../../../decide'
import { rewards } from '../../../registry'
import type { JourneyState } from '../../../types'

let mockIos = false
let mockIosShowsMoney = true
let mockHidden = false
let mockUsd: number | undefined = 9.12
// what GET /rewards says: true puts the user on the new rewards, undefined is no answer yet
let mockRewardsV3Screen: boolean | undefined = true
const mockPush = jest.fn()
jest.mock('@/utils/native-platform', () => ({
    ...jest.requireActual('@/utils/native-platform'),
    useNativePlatform: () => ({ isIOSNative: mockIos }),
}))
jest.mock('@/constants/referral-v3.consts', () => ({
    ...jest.requireActual('@/constants/referral-v3.consts'),
    get REFERRAL_V3_IOS_SHOWS_MONEY() {
        return mockIosShowsMoney
    },
}))
jest.mock('@/features/home/useBalanceVisibility', () => ({
    useBalanceVisibility: () => ({ isBalanceHidden: mockHidden }),
}))
jest.mock('../../../AttentionProvider', () => ({
    useAttention: () => ({ state: { userId: 'u1', rewardsPendingUsd: mockUsd } }),
}))
jest.mock('@/features/rewards/v3/useRewards', () => ({
    useRewards: () => ({
        query: { data: mockRewardsV3Screen === undefined ? undefined : { rewardsV3Screen: mockRewardsV3Screen } },
    }),
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/components/Home/HomeCarouselCTA/CarouselCTA', () => ({
    __esModule: true,
    default: (props: { title: ReactNode; description: ReactNode; onClick: () => void; onClose: () => void }) => (
        <div>
            <button onClick={props.onClick}>
                <span data-testid="title">{props.title}</span>
                <span data-testid="description">{props.description}</span>
            </button>
            <button onClick={props.onClose}>close</button>
        </div>
    ),
}))

import RewardsCardSurface from '../RewardsCard'

type Handlers = {
    onSnoozed: (until?: number) => void
    onAction: () => void
    onActed: () => void
    onDismissed: () => void
}
const RewardsCard = RewardsCardSurface as unknown as ComponentType<Handlers>

// es-AR is deltas only, layered as the app loads it
const LOCALES = {
    en,
    'es-419': es419,
    'es-AR': deepMerge(deepMerge(en, es419 as DeepPartial<typeof en>), esAR as DeepPartial<typeof en>),
    'pt-BR': ptBR,
}

function renderCard(locale: keyof typeof LOCALES = 'en') {
    const handlers = { onSnoozed: jest.fn(), onAction: jest.fn(), onActed: jest.fn(), onDismissed: jest.fn() }
    render(
        <NextIntlClientProvider locale={locale} messages={LOCALES[locale]} timeZone="UTC">
            <RewardsCard {...handlers} />
        </NextIntlClientProvider>
    )
    return handlers
}
const title = () => screen.getByTestId('title').textContent
const description = () => screen.getByTestId('description').textContent

beforeEach(() => {
    mockIos = false
    mockIosShowsMoney = true
    mockHidden = false
    mockUsd = 9.12
    mockRewardsV3Screen = true
    mockPush.mockClear()
})

describe('RewardsCard copy', () => {
    // dollars print as on Home in every locale: a period for the cents
    it.each([
        ['en', 'You have $9.12 in Rewards', 'Spend it on your next card or QR payment'],
        ['es-419', '$9.12 en Recompensas', 'Gástalo en tu próximo pago con tarjeta o QR'],
        ['es-AR', '$9.12 en Recompensas', 'Gastalo en tu próximo pago con tarjeta o QR'],
        ['pt-BR', '$9.12 em Recompensas', 'Gaste no seu próximo pagamento com cartão ou QR'],
    ] as const)('%s names the balance', (locale, wantTitle, wantDescription) => {
        renderCard(locale)
        expect(title()).toBe(wantTitle)
        expect(description()).toBe(wantDescription)
    })

    it('prints both decimals and the thousands comma', () => {
        mockUsd = 1256.4
        renderCard()
        expect(title()).toBe('You have $1,256.40 in Rewards')
    })

    it('names no amount while the user hides balances', () => {
        mockHidden = true
        renderCard()
        expect(title()).toBe('You have rewards waiting')
    })

    it('names no amount before the balance loads', () => {
        mockUsd = undefined
        renderCard()
        expect(title()).toBe('You have rewards waiting')
    })

    // the old rewards' pending amount is not spent by a card or QR payment, so the card must not say it is
    it.each([
        ['on the old rewards', false],
        ['before GET /rewards answers', undefined],
    ])('names no amount and promises no spending for a user %s', (_who, rewardsV3Screen) => {
        mockRewardsV3Screen = rewardsV3Screen
        renderCard()
        expect(title()).toBe('You have rewards waiting')
        expect(description()).toBe('Open Rewards to see what you have earned.')
    })
})

describe('RewardsCard on iOS', () => {
    it('shows the money copy while the rewards screen shows money there', () => {
        mockIos = true
        renderCard()
        expect(title()).toBe('You have $9.12 in Rewards')
    })

    it('shows the points copy, without dollars, if the gate turns money off', () => {
        mockIos = true
        mockIosShowsMoney = false
        renderCard()
        expect(title()).toBe('You have points waiting')
        expect(description()).not.toContain('$')
    })
})

describe('RewardsCard returns after 7 days', () => {
    const DAY_MS = 24 * 60 * 60 * 1000
    const T0 = Date.parse('2026-12-10T12:00:00Z')
    const at = (now: number, usd = 9.12) => ({ now, rewardsPendingUsd: usd }) as JourneyState

    beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(T0))
    afterEach(() => jest.restoreAllMocks())

    it('a close silences the ask on day 6 and not on day 8', () => {
        const { onSnoozed, onActed, onDismissed } = renderCard()
        fireEvent.click(screen.getByText('close'))
        // never the permanent answers
        expect(onActed).not.toHaveBeenCalled()
        expect(onDismissed).not.toHaveBeenCalled()
        expect(onSnoozed).toHaveBeenCalledTimes(1)
        const until = onSnoozed.mock.calls[0][0] as number
        const entry = { snoozedUntil: new Date(until).toISOString(), version: 'v3:9.12' }
        expect(isSilenced(rewards, entry, at(T0 + 6 * DAY_MS))).toBe(true)
        expect(isSilenced(rewards, entry, at(T0 + 8 * DAY_MS))).toBe(false)
        // a changed balance still returns it at once
        expect(isSilenced(rewards, entry, at(T0 + DAY_MS, 12))).toBe(false)
    })

    it('a tap opens Rewards, reports the tap and keeps the card', () => {
        const { onAction, onSnoozed, onActed, onDismissed } = renderCard()
        fireEvent.click(screen.getByTestId('title'))
        expect(mockPush).toHaveBeenCalledWith('/rewards')
        expect(onAction).toHaveBeenCalledWith({ cta: 'open_rewards' })
        expect(onSnoozed).not.toHaveBeenCalled()
        expect(onActed).not.toHaveBeenCalled()
        expect(onDismissed).not.toHaveBeenCalled()
    })
})
