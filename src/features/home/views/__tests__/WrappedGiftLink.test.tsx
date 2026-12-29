import { createEvent, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { WrappedGiftLink } from '../WrappedGiftLink'

const router = { push: jest.fn(), prefetch: jest.fn() }
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => router }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
let mockCovered = false
jest.mock('@/features/wrapped/useHomeCovered', () => ({ useHomeCovered: () => mockCovered }))
let mockPreferences: object | undefined
jest.mock('@/utils/general.utils', () => ({ getUserPreferences: () => mockPreferences }))
let mockCalm = false
const mockJump = jest.fn()
jest.mock('@/features/wrapped/giftJump', () => ({
    calm: () => mockCalm,
    giftIsFlying: () => false,
    jumpIntoWrapped: (...args: unknown[]) => mockJump(...args),
}))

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
    mockCalm = false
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

it('stays still for a member who unwrapped it, and with reduced motion', () => {
    mockPreferences = { wrappedOpened: true }
    renderWithIntl(<WrappedGiftLink {...home} />)
    mockPreferences = undefined
    mockCalm = true
    renderWithIntl(<WrappedGiftLink {...home} />)
    expect(animate).not.toHaveBeenCalled()
})

it('jumps into Wrapped on a tap and leaves a new tab to the browser', () => {
    renderWithIntl(<WrappedGiftLink {...home} />)
    const gift = screen.getByRole('link', { name: 'Wrapped ’26' })
    expect(gift).toHaveAttribute('href', '/home/wrapped')

    const newTab = createEvent.click(gift, { metaKey: true })
    // jsdom cannot open a tab; the app must not have taken the click before it gets here
    window.addEventListener('click', (event) => event.preventDefault(), { once: true })
    fireEvent(gift, newTab)
    expect(mockJump).not.toHaveBeenCalled()

    fireEvent.click(gift)
    const [picture, open] = mockJump.mock.lastCall as [HTMLElement, () => void]
    expect(picture).toHaveAttribute('data-wrapped-gift', 'home')
    open()
    expect(router.push).toHaveBeenCalledWith('/home/wrapped')
})
