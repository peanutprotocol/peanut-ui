/**
 * decision D12: Home's invite card uses neutral no-promise copy in every locale.
 */
import type { ComponentType, ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/i18n/app/messages/en.json'
import es419 from '@/i18n/app/messages/es-419.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'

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

describe('InviteCard', () => {
    it.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])(
        'promises no earnings and uses neutral invite copy (%s)',
        (locale) => {
            const card = renderCard(locale)
            expect(card.textContent).not.toMatch(PROMISES_EARNINGS)
            expect(card).toHaveTextContent(LOCALES[locale].global.inviteFriendsModal.descriptionNoRewards)
        }
    )
})
