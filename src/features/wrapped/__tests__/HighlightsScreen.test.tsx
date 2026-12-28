import '@testing-library/jest-dom'
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { WrappedFacts } from '../facts'
import { HighlightsScreen } from '../HighlightsScreen'
import type { Scene } from '../story'
import { quiet } from '../testFixtures'

const show = (scene: Scene, facts: Partial<WrappedFacts>) =>
    renderWithIntl(
        <HighlightsScreen scene={scene} facts={{ ...quiet, ...facts }} advance={jest.fn()} guessed={false} />
    )

it.each<[Scene, Partial<WrappedFacts>, string, string]>([
    ['regular', { repeatVisits: 22 }, '22 days at one merchant', 'They know my order.'],
    ['tap', { cards: 22 }, '22 card payments', 'My card got a workout.'],
    ['qr', { qr: 22 }, '22 QR payments', 'I always find the code.'],
    ['relay', { joins: 3 }, '3 people joined', 'Guest turned host.'],
    ['host', { joins: 1 }, '1 person joined', 'I brought the crew.'],
    ['crypto', { cryptoIn: 12 }, '12 crypto deposits', 'My wallet knows the way.'],
    ['collector', { badges: 4 }, '4 badges', 'I came for the stickers.'],
])('tells the %s joke under its number', (scene, facts, number, joke) => {
    show(scene, facts)
    const line = screen.getByText(number)
    expect(line.nextElementSibling).toBe(screen.getByText(joke))
})

it('keeps the country count off the passport card, because the quiz asks for it', () => {
    show('passport', { countries: ['AR', 'BR', 'IS'] })
    expect(screen.getByText('My payments crossed borders.')).toBeInTheDocument()
    expect(screen.queryByText('3 countries')).not.toBeInTheDocument()
})

it('does not repeat the joke that the currencies page already told', () => {
    show('dual', { weeks: [{ start: '2026-02-02', countries: ['AR'], dual: true }] })
    expect(screen.getByText('1 week with pesos and dollars')).toBeInTheDocument()
    expect(screen.queryByText('Pesos or dollars? Yes.')).not.toBeInTheDocument()
})

it('stamps the flag and keeps the short code for a country without a sticker', () => {
    const { container } = show('stamps', { countries: ['BR', 'IS'] })
    expect(screen.getByText('IS').querySelector('img')).toHaveAttribute('src', '/flags/is.svg')
    expect(screen.getByText('BR').querySelector('img')).toHaveAttribute('src', '/residence-stickers/br-brigadeiro.webp')
    expect(container).toHaveTextContent('2 countries')
})

// Every third week has no payment country.
const weeks = (count: number, dual = false) =>
    Array.from({ length: count }, (_, i) => ({
        start: new Date(Date.UTC(2025, 11, 29 + 7 * i)).toISOString().slice(0, 10),
        countries: i % 3 ? ['AR'] : [],
        dual,
    }))

it('shows every week of a year that fits on the page', () => {
    show('weeks', { weeks: weeks(30) })
    expect(screen.getAllByRole('img', { name: 'AR' })).toHaveLength(20)
    expect(screen.getAllByText('–')).toHaveLength(10)
})

it('leaves out the weeks without a country when the year is too long for the page', () => {
    show('weeks', { weeks: weeks(53) })
    expect(screen.getAllByRole('img', { name: 'AR' })).toHaveLength(35)
    expect(screen.queryByText('–')).not.toBeInTheDocument()
})

it('shows as many weeks with pesos and dollars as its title counts', () => {
    show('weeks', { weeks: weeks(53, true) })
    expect(screen.getByText('53 weeks with pesos and dollars')).toBeInTheDocument()
    expect(screen.getAllByText('–')).toHaveLength(18)
})
