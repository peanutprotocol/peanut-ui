import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/i18n/app/messages/en.json'
import es419 from '@/i18n/app/messages/es-419.json'
import esAR from '@/i18n/app/messages/es-AR.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import zhHans from '@/i18n/app/messages/zh-Hans.json'
import { deepMerge, type DeepPartial } from '@/i18n/app/deep-merge'
import type { MyFriendOffer } from '@/services/rewards'
import FriendOfferCard from '../FriendOfferCard'
import { friendOfferVersion, isFriendOfferSnoozed, snoozeFriendOffer } from '../friendOfferSnooze'

const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/components/Global/Icons/Icon', () => ({
    Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}))

const LOCALES = {
    en,
    'es-419': es419,
    'es-AR': deepMerge(deepMerge(en, es419 as DeepPartial<typeof en>), esAR as DeepPartial<typeof en>),
    'pt-BR': ptBR,
    'zh-Hans': zhHans,
}

const NOW = new Date(2026, 11, 15, 12, 0, 0).getTime()
const TOMORROW_ISO = new Date(2026, 11, 16, 9, 0, 0).toISOString()

const makeOffer = (over: Partial<MyFriendOffer> = {}): MyFriendOffer => ({
    inviterHandle: 'kush',
    spentUsd: 64,
    targetUsd: 100,
    rewardUsd: 10,
    spendEndDate: '2027-02-06',
    state: 'IN_PROGRESS',
    unlocksAt: null,
    ...over,
})

function renderCard(offer: MyFriendOffer, locale: keyof typeof LOCALES = 'en') {
    const onClose = jest.fn()
    const view = render(
        <NextIntlClientProvider locale={locale} messages={LOCALES[locale]} timeZone="UTC">
            <FriendOfferCard offer={offer} nowMs={NOW} onClose={onClose} />
        </NextIntlClientProvider>
    )
    return { ...view, onClose }
}

beforeAll(() => {
    jest.useFakeTimers({ now: new Date(NOW) })
})
afterAll(() => jest.useRealTimers())
beforeEach(() => {
    window.localStorage.clear()
    mockPush.mockClear()
})

describe('FriendOfferCard on Home', () => {
    it('renders $0 / $100 state with bar-only copy, 0% progress bar, and navigates to /rewards on tap', () => {
        const { container, onClose } = renderCard(makeOffer({ spentUsd: 0 }))
        expect(screen.getByText('$10 back on first $100')).toBeInTheDocument()
        expect(screen.getByText('Spend on card or QR by 6 Feb')).toBeInTheDocument()
        expect(container.querySelector('[style*="width: 0%"]')).toBeInTheDocument()
        fireEvent.click(screen.getByText('$10 back on first $100'))
        expect(mockPush).toHaveBeenCalledWith('/rewards')
        fireEvent.click(screen.getByRole('button', { name: /Close/i }))
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('renders in-progress $64 / $100 state with 64% progress bar and no dollar remaining copy', () => {
        const { container } = renderCard(makeOffer({ spentUsd: 64 }))
        expect(screen.getByText('$10 back on first $100')).toBeInTheDocument()
        expect(screen.getByText('Spend on card or QR by 6 Feb')).toBeInTheDocument()
        expect(screen.queryByText(/\$36/)).not.toBeInTheDocument()
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '64')
        expect(container.querySelector('[style*="width: 64%"]')).toBeInTheDocument()
    })

    it('renders LOCKED tomorrow state with On the way badge, tooltip that does not navigate, and 100% bar', () => {
        const { container } = renderCard(makeOffer({ spentUsd: 100, state: 'LOCKED', unlocksAt: TOMORROW_ISO }))
        expect(screen.getByText('$10 reward')).toBeInTheDocument()
        expect(screen.getByText('On the way')).toBeInTheDocument()
        expect(screen.getByText('Ready tomorrow')).toBeInTheDocument()
        expect(container.querySelector('[style*="width: 100%"]')).toBeInTheDocument()

        // tapping the (i) tooltip opens the explanation without triggering card navigation
        fireEvent.click(screen.getByTestId('home-friend-offer-unlocking-tooltip'))
        expect(screen.getByRole('tooltip')).toHaveTextContent(
            'We are checking this reward. Ready to spend in about 1 day.'
        )
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('renders IN_REVIEW state with 100% progress bar', () => {
        const { container } = renderCard(makeOffer({ spentUsd: 100, state: 'IN_REVIEW', unlocksAt: null }))
        expect(screen.getByText('$10 pending')).toBeInTheDocument()
        expect(screen.getByText('We are reviewing this reward.')).toBeInTheDocument()
        expect(container.querySelector('[style*="width: 100%"]')).toBeInTheDocument()
    })

    it.each([
        ['es-419', '$10 de vuelta en los primeros $100', 'Gasta con tarjeta o QR hasta el 6 feb'],
        ['es-AR', '$10 de vuelta en los primeros $100', 'Gastá con tarjeta o QR hasta el 6 feb'],
        ['pt-BR', '$10 de volta nos primeiros $100', 'Gaste com cartão ou QR até 6 fev'],
        ['zh-Hans', '累计消费满 $100 拿回 $10', '2月6日 前用卡或扫码消费'],
    ] as const)('renders localized copy cleanly in %s', (locale, wantTitle, wantDesc) => {
        renderCard(makeOffer({ spentUsd: 64 }), locale)
        expect(screen.getByText(wantTitle)).toBeInTheDocument()
        expect(screen.getByText(wantDesc)).toBeInTheDocument()
    })
})

describe('friendOfferSnooze', () => {
    const DAY_MS = 24 * 60 * 60 * 1000

    it('holds a close for 7 days for the same version and re-arms on progress or state change', () => {
        const v1 = friendOfferVersion({ state: 'IN_PROGRESS', spentUsd: 64 })
        expect(isFriendOfferSnoozed('user-a', v1, NOW)).toBe(false)
        snoozeFriendOffer('user-a', v1, NOW)
        expect(isFriendOfferSnoozed('user-a', v1, NOW + 6 * DAY_MS)).toBe(true)
        expect(isFriendOfferSnoozed('user-a', v1, NOW + 8 * DAY_MS)).toBe(false)
        // new spend amount re-arms immediately
        const v2 = friendOfferVersion({ state: 'IN_PROGRESS', spentUsd: 80 })
        expect(isFriendOfferSnoozed('user-a', v2, NOW + DAY_MS)).toBe(false)
        // state transition re-arms immediately
        const v3 = friendOfferVersion({ state: 'LOCKED', spentUsd: 100 })
        expect(isFriendOfferSnoozed('user-a', v3, NOW + DAY_MS)).toBe(false)
    })
})
