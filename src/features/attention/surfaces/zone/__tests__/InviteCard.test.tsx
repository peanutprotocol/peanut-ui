/**
 * decision D12: Home's invite card promises rewards as friends pay only to a user the api has put on the old
 * rewards, in every locale. the gate is the one InviteFriendsModal uses.
 */
import type { ComponentType, ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/i18n/app/messages/en.json'
import es419 from '@/i18n/app/messages/es-419.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'

// true only once the api has put the user on the old rewards; false while it loads, fails, or says new
let mockOldPromise = true
let mockCountry: string | null = 'AR'
jest.mock('@/features/rewards/v3/useRewardsV3Screen', () => ({ useOldRewardsPromise: () => mockOldPromise }))
jest.mock('../../../AttentionProvider', () => ({ useAttention: () => ({ state: { geoCountry: mockCountry } }) }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/utils/native-platform', () => ({
    ...jest.requireActual('@/utils/native-platform'),
    useNativePlatform: () => ({ isIOSNative: false }),
}))
jest.mock('@/components/Home/HomeCarouselCTA/CarouselCTA', () => ({
    __esModule: true,
    default: ({ title, description }: { title: ReactNode; description: ReactNode }) => (
        <div data-testid="invite-card">
            <p>{title}</p>
            <p>{description}</p>
        </div>
    ),
}))

import InviteCardSurface from '../InviteCard'

// the card reads only its dismiss handler
const InviteCard = InviteCardSurface as unknown as ComponentType<{ onDismissed: () => void }>

const LOCALES = { en, 'es-419': es419, 'pt-BR': ptBR }
// "the more they use, the more you earn", "earn rewards when they pay", and their es and pt twins
const PROMISES_EARNINGS = /earn|the more|ganas|ganás|ganhe|ganha|cuanto más|quanto mais/i

function renderCard(locale: keyof typeof LOCALES) {
    render(
        <NextIntlClientProvider locale={locale} messages={LOCALES[locale]} timeZone="UTC">
            <InviteCard onDismissed={jest.fn()} />
        </NextIntlClientProvider>
    )
    return screen.getByTestId('invite-card')
}

beforeEach(() => {
    mockOldPromise = true
    mockCountry = 'AR'
})

describe('InviteCard', () => {
    it('keeps the cashback copy in Argentina and Brazil for a user on the rewards screen of before', () => {
        expect(renderCard('en')).toHaveTextContent('The more they use, the more you earn!')
    })

    it.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])(
        'on the new rewards screen, and until the api answers, promises no earnings anywhere (%s)',
        (locale) => {
            mockOldPromise = false
            for (const country of ['AR', 'BR', 'US', null]) {
                mockCountry = country
                const card = renderCard(locale)
                expect(card.textContent).not.toMatch(PROMISES_EARNINGS)
                expect(card).toHaveTextContent(LOCALES[locale].global.inviteFriendsModal.descriptionNoRewards)
                document.body.innerHTML = ''
            }
        }
    )
})
