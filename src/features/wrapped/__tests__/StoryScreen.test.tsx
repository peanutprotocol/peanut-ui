import '@testing-library/jest-dom'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { dispatchBackPress, resetBackHandlersForTests } from '@/utils/back-handler'
import { quiet } from '../testFixtures'
import { StickerFlickScreen } from '../StickerFlickScreen'
import { Story } from '../StoryScreen'

jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('@/utils/confetti', () => ({ shootStarConfetti: jest.fn() }))
jest.mock('../useSoundtrack', () => ({
    useSoundtrack: () => ({ play: jest.fn(), unlock: jest.fn(), toggle: jest.fn(), muted: false }),
}))
jest.mock('../useWrappedExport', () => ({
    useWrappedExport: () => ({ status: 'ready', busy: false, canSave: true, canShare: false, save: jest.fn() }),
}))

// gift, tap, quiz, stamps, mate, count, role, album, toss, final, awards
const facts = { ...quiet, total: 4, cards: 4, purchaseDays: 4, activeDays: 4, countries: ['AR', 'BR'] }

const scene = () => document.querySelector('[data-scene]') as HTMLElement

async function openGift() {
    renderWithIntl(<Story facts={facts} avatar={null} exit={jest.fn()} />)
    // The box and the labelled button below it both open the gift.
    const gift = screen.getAllByRole('button', { name: 'Hold to shake' }).at(-1)!
    gift.focus()
    fireEvent.click(gift)
    await waitFor(() => expect(scene()).toHaveAttribute('data-scene', 'tap'))
}

beforeEach(() => {
    resetBackHandlersForTests()
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    jest.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches: true })
})

afterEach(() => jest.restoreAllMocks())

it('moves keyboard focus to the new scene when the control that changed it is gone', async () => {
    await openGift()
    expect(scene()).toHaveFocus()

    // A control that stays on screen keeps focus.
    const next = screen.getByRole('button', { name: 'Next' })
    next.focus()
    fireEvent.click(next)
    expect(scene()).toHaveAttribute('data-scene', 'quiz')
    expect(screen.getByRole('button', { name: 'Reveal' })).toHaveFocus()

    const guess = screen.getByRole('button', { name: '2' })
    guess.focus()
    fireEvent.click(guess)
    expect(scene()).toHaveAttribute('data-scene', 'stamps')
    expect(scene()).toHaveFocus()
})

it('reports the unwrapping, so Home can stop asking', async () => {
    const onOpen = jest.fn()
    renderWithIntl(<Story facts={facts} avatar={null} exit={jest.fn()} onOpen={onOpen} />)
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('button', { name: 'Hold to shake' }).at(-1)!)
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1))
})

it.each([
    '2026-12-31T23:59:00Z',
    '2027-01-01T00:30:00Z',
    '2027-01-01T02:59:00Z',
    '2027-01-01T03:00:00Z',
    '2027-01-15T12:00:00Z',
    '2027-01-31T12:00:00Z',
])('ends the date line on the gift at December 31 (%s)', (now) => {
    jest.useFakeTimers({ now: new Date(now) })
    renderWithIntl(<Story facts={facts} avatar={null} exit={jest.fn()} />)
    expect(screen.getByText('Jan 1 – Dec 31')).toBeInTheDocument()
    jest.useRealTimers()
})

it('leaves focus alone on the first frame', () => {
    renderWithIntl(<Story facts={facts} avatar={null} exit={jest.fn()} />)
    expect(scene()).not.toHaveFocus()
    expect(document.body).toHaveFocus()
})

it('moves focus to the scene when Skip turns into Make my poster after the last sticker is caught', async () => {
    renderWithIntl(<Story facts={quiet} avatar={null} exit={jest.fn()} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Hold to shake' }).at(-1)!)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'More tacos' }))
    expect(scene()).toHaveAttribute('data-scene', 'toss')

    const skip = screen.getByRole('button', { name: 'Skip' })
    // Skip keeps its own tap area instead of the row's stretched second slot
    expect(skip.parentElement).toHaveClass('flex-1', 'justify-center')
    skip.focus()
    const catches = screen.getAllByRole('button', { name: /^Catch sticker/ })
    catches.forEach((target) => fireEvent.click(target))
    expect(screen.getByRole('button', { name: 'Make my poster' })).toBeInTheDocument()
    expect(scene()).toHaveFocus()
})

it('returns from a poster or the sticker album to the scene behind it on Back', async () => {
    await openGift()

    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    expect(screen.getByRole('region', { name: 'Preview' })).toBeInTheDocument()
    act(() => expect(dispatchBackPress()).toBe(true))
    expect(screen.queryByRole('region', { name: 'Preview' })).not.toBeInTheDocument()
    expect(scene()).toHaveAttribute('data-scene', 'tap')

    fireEvent.click(screen.getByRole('button', { name: 'My stickers' }))
    expect(scene()).toHaveAttribute('data-scene', 'book')
    act(() => expect(dispatchBackPress()).toBe(true))
    expect(scene()).toHaveAttribute('data-scene', 'tap')

    // On the story itself, Back is left to the app, which closes Wrapped.
    expect(dispatchBackPress()).toBe(false)
})

it.each([
    ['host', 'It’s on your profile now.'],
    ['qr', '“QR cowboy” is on your profile.'],
    [undefined, null],
] as const)('says on the final page which title is on the profile (%s)', (badge, line) => {
    const design = {
        face: '/wrapped/gift.webp',
        decals: ['/wrapped/crew.webp'],
        tilted: false,
        moment: 'host' as const,
    }
    renderWithIntl(
        <StickerFlickScreen
            design={design}
            change={jest.fn()}
            avatar={jest.fn()}
            paint={jest.fn()}
            highlights={['host']}
            finished
            badge={badge}
        />
    )
    expect(screen.queryByText(/on your profile/)?.textContent ?? null).toBe(line)
})

// One payment: gift, debut, wish, toss, hello. No final page, and the wish can be skipped straight to the end.
it('claims the badge once, before the last page of a short story names it', async () => {
    const once = { ...quiet, total: 1, cards: 1, purchaseDays: 1, activeDays: 1, countries: ['AR'] }
    const onFinish = jest.fn()
    renderWithIntl(<Story facts={once} avatar={null} badge="debut" exit={jest.fn()} onFinish={onFinish} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Hold to shake' }).at(-1)!)
    await waitFor(() => expect(scene()).toHaveAttribute('data-scene', 'debut'))
    expect(onFinish).not.toHaveBeenCalled()
    const line = '“First bite” is on your profile.'

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(scene()).toHaveAttribute('data-scene', 'wish')
    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(line)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(scene()).toHaveAttribute('data-scene', 'hello')
    expect(screen.getByText(line)).toBeInTheDocument()
    expect(onFinish).toHaveBeenCalledTimes(1)
})

it('claims the badge at the sticker game of a full story, not earlier', async () => {
    const onFinish = jest.fn()
    renderWithIntl(<Story facts={facts} avatar={null} exit={jest.fn()} onFinish={onFinish} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Hold to shake' }).at(-1)!)
    await waitFor(() => expect(scene()).toHaveAttribute('data-scene', 'tap'))
    for (let i = 0; i < 12 && scene().dataset.scene !== 'toss'; i++) {
        expect(onFinish).not.toHaveBeenCalled()
        fireEvent.click(screen.getAllByRole('button', { name: /^(Next|Reveal|Skip|Toss Peanut)$/ }).at(-1)!)
    }
    expect(scene()).toHaveAttribute('data-scene', 'toss')
    expect(onFinish).toHaveBeenCalledTimes(1)
})
