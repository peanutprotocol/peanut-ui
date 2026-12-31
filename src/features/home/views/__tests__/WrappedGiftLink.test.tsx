import { createEvent, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { WrappedGiftLink } from '../WrappedGiftLink'

const router = { push: jest.fn(), prefetch: jest.fn() }
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => router }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
const mockJump = jest.fn()
jest.mock('@/features/wrapped/giftJump', () => ({
    jumpIntoWrapped: (...args: unknown[]) => mockJump(...args),
}))

it('keeps the gift still without a banner when Activity reloads', () => {
    const animate = jest.fn()
    Element.prototype.animate = animate
    try {
        renderWithIntl(<WrappedGiftLink />).unmount()
        renderWithIntl(<WrappedGiftLink />)
        const gift = screen.getByRole('link', { name: 'Wrapped ’26' })
        expect(gift).toHaveTextContent(/^$/)
        expect(animate).not.toHaveBeenCalled()
    } finally {
        Reflect.deleteProperty(Element.prototype, 'animate')
    }
})

it('jumps into Wrapped on a tap and leaves a new tab to the browser', () => {
    renderWithIntl(<WrappedGiftLink />)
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
