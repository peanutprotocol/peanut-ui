import '@testing-library/jest-dom'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import posthog from 'posthog-js'
import en from '@/i18n/app/messages/en.json'
import es from '@/i18n/app/messages/es-419.json'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import type { Card } from '../journey'
import type { ComponentProps } from 'react'
import { PosterScreen } from '../PosterScreen'
import { useWrappedExport } from '../useWrappedExport'

jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('../useWrappedExport', () => ({ useWrappedExport: jest.fn() }))
type Locale = ComponentProps<typeof NextIntlClientProvider>['locale']
const mockExport = jest.mocked(useWrappedExport)

const poster = (withText: boolean) =>
    mockExport.mockReturnValue({
        status: 'ready',
        busy: false,
        canSave: true,
        canShare: true,
        withText,
        share: jest.fn(),
        save: jest.fn(),
        retry: jest.fn(),
    })

function show(card: Card, { username = 'ana' as string | null, messages = en, locale = 'en' as Locale } = {}) {
    render(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
            <PosterScreen
                card={card}
                countries={['AR', 'BR']}
                question="late"
                bananas={2}
                tone="sky"
                username={username}
                changeColor={jest.fn()}
                close={jest.fn()}
                action={jest.fn()}
            />
        </NextIntlClientProvider>
    )
}
const text = () => mockExport.mock.lastCall![2]
const LINK = `${window.location.origin}/invite?code=ana&utm_source=app&utm_medium=referral&utm_campaign=referral&utm_content=wrapped`
const WISH: Card = { wish: 'tacos', face: '/avatars/basic/frog.webp', souvenir: '/wrapped/gift.webp' }

beforeEach(() => {
    jest.clearAllMocks()
    poster(true)
})

it.each<[string, Card, string]>([
    ['a title card', 'host', 'My 2026 on Peanut: Party starter. Join me: '],
    ['the passport', 'stamps', 'My 2026 on Peanut: Payment passport. Join me: '],
    ['the chat question', 'question', 'My 2026 on Peanut. Join me: '],
    ['the wish', WISH, 'My 2026 on Peanut. Join me: '],
])('invites from %s, and prints the address on the picture', (_, card, words) => {
    show(card)
    expect(text()).toBe(words + LINK)
    expect(screen.getByText('peanut.me')).toBeInTheDocument()
    expect(screen.queryByText(/ana/)).not.toBeInTheDocument()
})

it('asks for a guess when the passport hides its count', () => {
    show('stamps')
    fireEvent.click(screen.getByRole('button', { name: 'Guess my count' }))
    expect(text()).toBe('Guess how many countries I paid in during 2026: ' + LINK)
})

it('adds no period to a title that is a question', () => {
    show('coupon', { messages: es as unknown as typeof en, locale: 'es-419' })
    expect(text()).toBe('Mi 2026 en Peanut: ¿Un café? Únete: ' + LINK)
})

it('names what leaves the phone', () => {
    show('host')
    expect(screen.getByRole('status')).toHaveTextContent('Shares this image and your invite link.')
})

it('names only the picture where only the picture goes', () => {
    poster(false)
    show('host')
    expect(screen.getByRole('status')).toHaveTextContent('Only this image is shared.')
})

it.each([
    ['ana', 'invite_code'],
    [null, 'none'],
])('reports a shared link for %s as %s, with no personal data', (username, link_type) => {
    show('host', { username })
    expect(posthog.capture).not.toHaveBeenCalled()
    mockExport.mock.lastCall![3]()
    expect(jest.mocked(posthog.capture).mock.calls).toEqual([
        [ANALYTICS_EVENTS.INVITE_LINK_SHARED, { source: 'wrapped', link_type, channel: 'native_share' }],
    ])
    if (!username) expect(text()).toBe(`My 2026 on Peanut: Party starter. Join me: ${window.location.origin}`)
})
