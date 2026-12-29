import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/i18n/app/messages/en.json'
import es419 from '@/i18n/app/messages/es-419.json'
import esAR from '@/i18n/app/messages/es-AR.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import zhHans from '@/i18n/app/messages/zh-Hans.json'
import { deepMerge, type DeepPartial } from '@/i18n/app/deep-merge'
import type { MyFriendOffer } from '@/services/rewards'
import { useBalanceVisibility } from '@/features/home/useBalanceVisibility'
import FriendOfferCard from '../FriendOfferCard'
import { friendOfferVersion, isFriendOfferSnoozed, snoozeFriendOffer } from '../friendOfferSnooze'

const mockPush = jest.fn()
jest.mock('../../../AttentionProvider', () => ({ useAttention: () => ({ state: { userId: 'invited-user' } }) }))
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

// the title and deadline copy is owned by the locale files, so the expectations read it from them
const fill = (message: string, values: Record<string, string>) =>
    Object.entries(values).reduce((text, [key, value]) => text.replace(`{${key}}`, value), message)
const titleIn = (locale: keyof typeof LOCALES) =>
    fill(LOCALES[locale].home.carousel.friendOffer.title, { target: '$100', reward: '$10' })
const TITLE = titleIn('en')
// the card button's name starts with its title; the close button's starts with "Close"
const startsWith = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
const cardButton = (text = TITLE) => screen.getByRole('button', { name: startsWith(text) })

const openDetails = () => {
    fireEvent.click(cardButton())
    return screen.getByTestId('home-friend-offer-details')
}

describe('FriendOfferCard on Home', () => {
    it('renders $0 / $100 with the target headline, info icon, 0% bar, $0 spent and $100 remaining', () => {
        const { container, onClose } = renderCard(makeOffer({ spentUsd: 0 }))
        const card = screen.getByTestId('home-friend-offer')
        expect(within(card).getByText(TITLE)).toBeInTheDocument()
        expect(within(card).getByTestId('icon-info')).toBeInTheDocument()
        expect(within(card).getByText('$0 spent')).toBeInTheDocument()
        expect(within(card).getByTestId('home-friend-offer-remaining')).toHaveTextContent('$100')
        expect(container.querySelector('[style*="width: 0%"]')).toBeInTheDocument()
        expect(within(card).getByText('Card or QR payments · By 6 Feb')).toBeInTheDocument()
        expect(cardButton()).toHaveAccessibleDescription('Card or QR payments · By 6 Feb')
        fireEvent.click(screen.getByRole('button', { name: /Close/i }))
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('respects the Home eye toggle in both the card and the open details, including the progress value', () => {
        const { result } = renderHook(() => useBalanceVisibility('invited-user'))
        renderCard(makeOffer({ spentUsd: 64.25 }))
        expect(screen.getByText('$64.25 spent')).toBeInTheDocument()
        act(() => result.current.toggleBalanceVisibility())
        const card = screen.getByTestId('home-friend-offer')
        const sheet = openDetails()
        for (const surface of [card, sheet]) {
            expect(surface).not.toHaveTextContent(/64\.25|35\.75/)
            expect(surface.querySelector('[role="progressbar"]')).toBeNull()
        }
        // the rule and the last day are the offer's, not the user's spend, so they stay
        expect(card).toHaveTextContent('Card or QR payments · By 6 Feb')
        act(() => result.current.toggleBalanceVisibility())
        for (const surface of [card, sheet]) {
            expect(surface).toHaveTextContent('$64.25 spent')
            expect(surface).toHaveTextContent('$35.75 to go')
        }
    })

    it('renders in-progress $64 / $100 with a 64% bar, the spent amount and the remaining amount', () => {
        const { container } = renderCard(makeOffer({ spentUsd: 64 }))
        expect(screen.getByText('$64 spent')).toBeInTheDocument()
        expect(screen.getByTestId('home-friend-offer-remaining')).toHaveTextContent('$36')
        expect(cardButton()).toHaveAccessibleName(TITLE)
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '64')
        expect(container.querySelector('[style*="width: 64%"]')).toBeInTheDocument()
    })

    it('opens the details sheet on tap, with card or QR and the real deadline, and stays on Home', () => {
        const onActed = jest.fn()
        render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
                <FriendOfferCard
                    offer={makeOffer({ spentUsd: 64 })}
                    nowMs={NOW}
                    onActed={onActed}
                    onClose={jest.fn()}
                />
            </NextIntlClientProvider>
        )
        expect(screen.queryByTestId('home-friend-offer-details')).not.toBeInTheDocument()
        const sheet = openDetails()
        expect(onActed).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()
        expect(within(sheet).getByText(TITLE)).toBeInTheDocument()
        expect(within(sheet).getByText(en.referralRewards.howStep1Body)).toBeInTheDocument()
        expect(within(sheet).getByText('Spend by 6 Feb.')).toBeInTheDocument()
        expect(within(sheet).getByText('$64 spent')).toBeInTheDocument()
        expect(within(sheet).getByTestId('home-friend-offer-remaining')).toHaveTextContent('$36')
        expect(within(sheet).getByText(en.referralRewards.unlockingTooltip)).toBeInTheDocument()
    })

    it('opens the details from the keyboard: the card is one native button', () => {
        renderCard(makeOffer({ spentUsd: 64 }))
        const trigger = cardButton()
        expect(trigger.tagName).toBe('BUTTON')
        expect(trigger).toHaveAttribute('type', 'button')
        trigger.focus()
        expect(trigger).toHaveFocus()
        // a native button turns enter and space into a click
        fireEvent.click(trigger)
        expect(screen.getByTestId('home-friend-offer-details')).toBeInTheDocument()
        // the close button is a sibling, not nested in the card button
        expect(trigger.querySelector('button')).toBeNull()
    })

    it('renders LOCKED tomorrow state with On the way badge, Ready tomorrow., and hides progress bar and info icon', () => {
        renderCard(makeOffer({ spentUsd: 100, state: 'LOCKED', unlocksAt: TOMORROW_ISO }))
        expect(screen.getByText('$10 reward')).toBeInTheDocument()
        expect(screen.getByText('On the way')).toBeInTheDocument()
        expect(screen.getByText('Ready tomorrow.')).toBeInTheDocument()
        expect(screen.queryByText(/Card or QR payments/)).not.toBeInTheDocument()
        expect(cardButton('$10 reward')).toHaveAccessibleDescription('Ready tomorrow.')
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
        expect(screen.queryByTestId('home-friend-offer-unlocking-tooltip')).not.toBeInTheDocument()
        expect(screen.queryByTestId('icon-info')).not.toBeInTheDocument()
        expect(screen.queryByText(/spent/)).not.toBeInTheDocument()
    })

    it('opens LOCKED details with the ready timing and the unlock wait', () => {
        renderCard(makeOffer({ spentUsd: 100, state: 'LOCKED', unlocksAt: TOMORROW_ISO }))
        fireEvent.click(cardButton('$10 reward'))
        const sheet = screen.getByTestId('home-friend-offer-details')
        expect(within(sheet).getByText('Ready tomorrow.')).toBeInTheDocument()
        expect(within(sheet).getByText('On the way')).toBeInTheDocument()
        expect(within(sheet).getByText(en.referralRewards.unlockingTooltip)).toBeInTheDocument()
        expect(within(sheet).queryByRole('progressbar')).not.toBeInTheDocument()
    })

    it('renders IN_REVIEW state without progress bar, and its details say it is under review', () => {
        renderCard(makeOffer({ spentUsd: 100, state: 'IN_REVIEW', unlocksAt: null }))
        expect(screen.getByText('$10 reward')).toBeInTheDocument()
        expect(screen.getByText('We are reviewing this reward.')).toBeInTheDocument()
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
        fireEvent.click(cardButton('$10 reward'))
        const sheet = screen.getByTestId('home-friend-offer-details')
        expect(within(sheet).getByText(en.referralRewards.underReviewBody)).toBeInTheDocument()
        expect(within(sheet).queryByRole('progressbar')).not.toBeInTheDocument()
    })

    it.each([
        ['es-419', 'Pagos con tarjeta o QR · Hasta el 6 feb', 'Hasta el 6 feb.'],
        ['es-AR', 'Pagos con tarjeta o QR · Hasta el 6 feb', 'Hasta el 6 feb.'],
        ['pt-BR', 'Pagamentos com cartão ou QR · Até 6 fev', 'Até 6 fev.'],
        ['zh-Hans', '用卡或扫码付款 · 截止至 2月6日', '消费截止日期为2月6日。'],
    ] as const)('renders localized copy cleanly in %s', (locale, wantRule, wantDesc) => {
        renderCard(makeOffer({ spentUsd: 64 }), locale)
        const card = screen.getByTestId('home-friend-offer')
        expect(within(card).getByText(titleIn(locale))).toBeInTheDocument()
        expect(within(card).getByText(wantRule)).toBeInTheDocument()
        fireEvent.click(within(card).getAllByRole('button')[0])
        expect(within(screen.getByTestId('home-friend-offer-details')).getByText(wantDesc)).toBeInTheDocument()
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
