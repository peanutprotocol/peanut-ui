import { createEvent, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { WrappedGiftLink } from '../WrappedGiftLink'

const router = { push: jest.fn() }
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => router }))
const mockHaptic = jest.fn()
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: mockHaptic }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
let mockCovered = false
jest.mock('@/features/wrapped/useHomeCovered', () => ({ useHomeCovered: () => mockCovered }))
let mockPreferences: object | undefined
jest.mock('@/utils/general.utils', () => ({ getUserPreferences: () => mockPreferences }))

const animate = jest.fn()
/** A new visit to Home. */
const visit = () => ({ invitedAt: { current: null as number | null } })
let home = visit()
beforeEach(() => {
    jest.clearAllMocks()
    animate.mockImplementation(() => ({ currentTime: 0 }))
    home = visit()
    Element.prototype.animate = animate
    mockCovered = false
    mockPreferences = undefined
})

it('asks once: the gift and its label play together, and not again on a re-render', () => {
    const { rerender } = renderWithIntl(<WrappedGiftLink {...home} />)
    expect(animate).toHaveBeenCalledTimes(2)
    rerender(<WrappedGiftLink {...home} />)
    expect(animate).toHaveBeenCalledTimes(2)
})

it('goes on from where it was when Activity draws the gift again', () => {
    const now = jest.spyOn(performance, 'now').mockReturnValue(1000)
    renderWithIntl(<WrappedGiftLink {...home} />).unmount()
    now.mockReturnValue(4000)
    renderWithIntl(<WrappedGiftLink {...home} />).unmount()
    expect(animate.mock.results.map((motion) => motion.value.currentTime)).toEqual([0, 0, 3000, 3000])

    now.mockReturnValue(20_000)
    renderWithIntl(<WrappedGiftLink {...home} />)
    expect(animate).toHaveBeenCalledTimes(4)
    now.mockRestore()
})

it('waits for an open prompt to close', () => {
    mockCovered = true
    const { rerender } = renderWithIntl(<WrappedGiftLink {...home} />)
    expect(animate).not.toHaveBeenCalled()
    mockCovered = false
    rerender(<WrappedGiftLink {...home} />)
    expect(animate).toHaveBeenCalledTimes(2)
})

it('stays still for a member who unwrapped it', () => {
    mockPreferences = { wrappedOpened: true }
    renderWithIntl(<WrappedGiftLink {...home} />)
    expect(animate).not.toHaveBeenCalled()
})

it.each(['reduced motion', 'no Web Animations'])('still opens immediately with %s', (mode) => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const preference = jest
        .spyOn(window, 'matchMedia')
        .mockReturnValue({ ...media, matches: mode === 'reduced motion' })
    if (mode === 'no Web Animations') Reflect.deleteProperty(Element.prototype, 'animate')
    try {
        renderWithIntl(<WrappedGiftLink {...home} />)
        fireEvent.click(screen.getByRole('link', { name: 'Wrapped ’26' }))
        expect(router.push).toHaveBeenCalledWith('/home/wrapped')
        expect(animate).not.toHaveBeenCalled()
    } finally {
        preference.mockRestore()
        Element.prototype.animate = animate
    }
})

it('opens once on a double tap without hiding the gift or covering the page', () => {
    renderWithIntl(<WrappedGiftLink {...home} />)
    const gift = screen.getByRole('link', { name: 'Wrapped ’26' })
    expect(gift).toHaveAttribute('href', '/home/wrapped')
    fireEvent.click(gift)
    fireEvent.click(gift)
    expect(mockHaptic).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/home/wrapped')
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(gift.querySelector('[data-wrapped-gift="home"]')).toBeVisible()
    expect(document.querySelector('body > [aria-hidden]')).toBeNull()
})

it.each(['metaKey', 'ctrlKey', 'shiftKey', 'altKey'])('leaves a click with %s to the browser', (modifier) => {
    renderWithIntl(<WrappedGiftLink {...home} />)
    const gift = screen.getByRole('link', { name: 'Wrapped ’26' })
    const click = createEvent.click(gift, { [modifier]: true })
    // jsdom cannot open a tab. Check that the app let the event through before stopping it here.
    let prevented = true
    window.addEventListener(
        'click',
        (event) => {
            prevented = event.defaultPrevented
            event.preventDefault()
        },
        { once: true }
    )
    fireEvent(gift, click)
    expect(prevented).toBe(false)
    expect(router.push).not.toHaveBeenCalled()
})

it('does not push a second page while the launch link holds Home', () => {
    mockCovered = true
    renderWithIntl(<WrappedGiftLink {...home} />)
    fireEvent.click(screen.getByRole('link', { name: 'Wrapped ’26' }))
    expect(router.push).not.toHaveBeenCalled()
})
