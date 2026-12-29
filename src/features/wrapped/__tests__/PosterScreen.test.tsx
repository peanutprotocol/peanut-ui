import '@testing-library/jest-dom'
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { Card } from '../journey'
import { PosterScreen } from '../PosterScreen'

jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('../useWrappedExport', () => ({
    useWrappedExport: () => ({ status: 'ready', busy: false, canSave: true, canShare: true }),
}))

const WISH: Card = { wish: 'tacos', face: '/avatars/basic/frog.webp', souvenir: '/wrapped/gift.webp' }

it.each<[string, Card]>([
    ['a title card', 'host'],
    ['the passport', 'stamps'],
    ['the chat question', 'question'],
    ['the wish', WISH],
])('prints the address on %s and says that only the picture is shared', (_, card) => {
    renderWithIntl(
        <PosterScreen
            card={card}
            countries={['AR', 'BR']}
            question="late"
            bananas={2}
            tone="sky"
            changeColor={jest.fn()}
            close={jest.fn()}
            action={jest.fn()}
        />
    )
    expect(screen.getByText('peanut.me')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Only this image is shared.')
})
