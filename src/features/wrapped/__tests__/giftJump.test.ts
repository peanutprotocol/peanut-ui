import { jumpBackHome, jumpIntoWrapped } from '../giftJump'

const animate = jest.fn()
const place = (spot: string) => {
    document.body.innerHTML = `<span><img data-wrapped-gift="${spot}" /></span>`
    return document.querySelector<HTMLElement>('img')!
}

beforeEach(() => {
    animate.mockReset().mockReturnValue({ finished: Promise.resolve() })
    Element.prototype.animate = animate
    Element.prototype.getAnimations = () => []
})

const curtains = () => document.querySelectorAll('body > [aria-hidden]').length

it('opens the page while the sky covers Home, then takes the sky away', async () => {
    const open = jest.fn(() => {
        expect(curtains()).toBe(1)
        place('story')
    })
    await jumpIntoWrapped(place('home'), open)
    expect(open).toHaveBeenCalledTimes(1)
    expect(curtains()).toBe(0)
})

it('stays where the member went when they press Back during the flight', async () => {
    const open = jest.fn()
    const flight = jumpIntoWrapped(place('home'), open)
    // the page before may be Home too, so the address tells nothing
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(await flight).toBe(true)
    expect(open).not.toHaveBeenCalled()
    expect(curtains()).toBe(0)
})

it('goes back one page when the member closes and presses Back, or closes twice', async () => {
    const land = () => jumpIntoWrapped(place('home'), () => void place('story'))
    const leave = jest.fn(() => void place('home'))
    await land()
    await Promise.all([jumpBackHome(leave), jumpBackHome(leave)])
    expect(leave).toHaveBeenCalledTimes(1)

    await land()
    const flight = jumpBackHome(leave)
    window.dispatchEvent(new PopStateEvent('popstate'))
    place('home')
    await flight
    expect(leave).toHaveBeenCalledTimes(1)
})

it('ignores a second tap during the flight', async () => {
    const open = jest.fn(() => void place('story'))
    const gift = place('home')
    await Promise.all([jumpIntoWrapped(gift, open), jumpIntoWrapped(gift, open)])
    expect(open).toHaveBeenCalledTimes(1)
})

it('still opens the page, once, when the browser cannot play the flight', async () => {
    animate.mockImplementation(() => {
        throw new Error('no animations here')
    })
    const open = jest.fn()
    await expect(jumpIntoWrapped(place('home'), open)).rejects.toThrow('no animations here')
    expect(open).toHaveBeenCalledTimes(1)
    expect(curtains()).toBe(0)
})

it('flies back only after a jump, and not once the member has left another way', async () => {
    const leave = jest.fn(() => void place('home'))
    window.dispatchEvent(new PopStateEvent('popstate'))
    place('story')
    await jumpBackHome(leave)
    expect(leave).toHaveBeenCalledTimes(1)
    expect(animate).not.toHaveBeenCalled()

    await jumpIntoWrapped(place('home'), () => void place('story'))
    animate.mockClear()
    await jumpBackHome(leave)
    expect(leave).toHaveBeenCalledTimes(2)
    expect(animate).toHaveBeenCalled()
    expect(document.querySelector<HTMLElement>('img')!.style.visibility).toBe('')
})

it('opens the gift without a layer when the browser has no Web Animations', async () => {
    const open = jest.fn()
    Reflect.deleteProperty(Element.prototype, 'animate')
    try {
        await jumpIntoWrapped(place('home'), open)
        expect(open).toHaveBeenCalledTimes(1)
        expect(curtains()).toBe(0)
    } finally {
        Element.prototype.animate = animate
    }
})
