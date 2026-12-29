import styles from './giftJump.module.css'

/** Where a flight can start or land. `data-wrapped-gift` marks the picture itself. */
export type GiftSpot = 'home' | 'loading' | 'story'
const find = (...spots: GiftSpot[]) =>
    spots.map((spot) => document.querySelector<HTMLElement>(`[data-wrapped-gift="${spot}"]`)).find((spot) => !!spot)

const nextFrame = () => new Promise((done) => requestAnimationFrame(done))
/** Waits for a page to show its gift. Gives up after `ms`, so a slow page never holds the member behind the sky. */
export async function waitForGift(ms: number, ...spots: GiftSpot[]) {
    const end = performance.now() + ms
    let gift = find(...spots)
    while (!gift && performance.now() < end) {
        await nextFrame()
        gift = find(...spots)
    }
    return gift
}

export const calm = () =>
    typeof Element.prototype.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches

const PICTURE = '/wrapped/gift.webp'
const FADE = 200
const OUT = 1000
/** The sky covers the whole screen at this share of the way out. */
const COVERED = 0.72
const BACK = 700

let flying = false
export const giftIsFlying = () => flying

// True from a jump until the member leaves the page by any way but the X, which reads it first.
let cameFromHome = false

interface Place {
    x: number
    y: number
    size: number
}
function placeOf(element: HTMLElement): Place {
    const box = element.getBoundingClientRect()
    return {
        x: box.left + box.width / 2,
        // a gift below the fold flies from the edge of the screen
        y: Math.min(window.innerHeight, Math.max(0, box.top + box.height / 2)),
        // offsetWidth ignores the tilt; the rest is how far the invitation has grown
        size: element.offsetWidth * (parseFloat(getComputedStyle(element.parentElement!).scale) || 1),
    }
}
/** About where the story draws its gift. The landing corrects the rest. */
const middle = (): Place => ({
    x: window.innerWidth / 2,
    y: window.innerHeight * 0.48,
    size: Math.min(window.innerWidth - 60, 388) * 0.77,
})

function curtain(size: number) {
    const flight = document.createElement('div')
    const sky = document.createElement('div')
    const gift = document.createElement('img')
    flight.className = styles.flight
    sky.className = styles.sky
    gift.className = styles.gift
    gift.src = PICTURE
    gift.alt = ''
    gift.style.width = gift.style.height = `${size}px`
    flight.setAttribute('aria-hidden', 'true')
    flight.append(sky, gift)
    document.body.append(flight)
    const at = ({ x, y, size: wide }: Place, turn = 0, stretch = [1, 1], lift = 0): Keyframe => ({
        transform: `translate(${x - size / 2}px, ${y - size / 2 - lift}px) rotate(${turn}deg) scale(${(wide / size) * stretch[0]}, ${(wide / size) * stretch[1]})`,
    })
    const hole = ({ x, y }: Place, radius: number): Keyframe => ({ clipPath: `circle(${radius}px at ${x}px ${y}px)` })
    return { sky, gift, at, hole, remove: () => flight.remove() }
}
const reach = ({ x, y }: Place) => Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** The flight only decorates a change of page: if it breaks, the page still changes, once. */
function once(change: () => void) {
    let done = false
    return () => {
        if (!done) change()
        done = true
    }
}

/** Whether the member has pressed Back since. The flight then leaves the page they went to alone. */
function watchBack() {
    let pressed = false
    window.addEventListener('popstate', () => (pressed = true), { once: true })
    return () => pressed
}

/** The gift jumps off Home and lands as the gift on Wrapped's first page. The page changes once the sky covers it.
 * Answers whether the member pressed Back instead, and so stays where they are. */
export async function jumpIntoWrapped(from: HTMLElement, openPage: () => void) {
    if (flying) return false
    if (calm()) {
        openPage()
        return false
    }
    flying = true
    const left = watchBack()
    const open = once(() => {
        if (!left()) openPage()
    })
    const start = placeOf(from)
    const target = middle()
    const { sky, gift, at, hole, remove } = curtain(target.size)
    from.style.visibility = 'hidden'
    try {
        const far = reach(start)
        sky.animate(
            [
                hole(start, 0),
                { ...hole(start, start.size * 0.62), offset: 0.12, easing: 'cubic-bezier(.55,0,.35,1)' },
                { ...hole(start, far), offset: COVERED },
                hole(start, far),
            ],
            { duration: OUT, fill: 'both' }
        )
        const top = {
            ...target,
            x: start.x + (target.x - start.x) * 0.6,
            y: Math.min(start.y, target.y),
            size: target.size * 0.62,
        }
        const flight = gift.animate(
            [
                { ...at(start, -6), easing: 'ease-out' },
                { ...at(start, -6, [1.35, 0.95]), offset: 0.12, easing: 'cubic-bezier(.2,.7,.4,1)' },
                { ...at(top, 14, [1, 1], window.innerHeight * 0.2), offset: 0.5, easing: 'cubic-bezier(.6,0,.9,.5)' },
                { ...at(target, 0, [1.13, 0.84], -12), offset: 0.74, easing: 'ease-out' },
                { ...at(target, -2, [0.98, 1.03], 16), offset: 0.87, easing: 'ease-in' },
                at(target),
            ],
            { duration: OUT, fill: 'both' }
        )
        await pause(OUT * COVERED)
        if (left()) return true
        open()
        cameFromHome = true
        window.addEventListener('popstate', () => (cameFromHome = false), { once: true })
        const [page] = await Promise.all([
            waitForGift(1500, 'story').then((story) => story ?? find('loading')),
            flight.finished,
        ])
        if (page) {
            await gift.animate([at(target), at(placeOf(page))], { duration: FADE, easing: 'ease-out', fill: 'both' })
                .finished
            // the page's gift takes over from its first frame, so the change does not show
            page.getAnimations({ subtree: true }).forEach((motion) => (motion.currentTime = 0))
        }
        gift.remove()
        await sky.animate({ opacity: [1, 0] }, { duration: FADE, fill: 'both' }).finished
        return false
    } finally {
        open()
        from.style.visibility = ''
        remove()
        flying = false
    }
}

/** The X after a jump: the gift goes back to its place beside Activity. */
export async function jumpBackHome(leavePage: () => void) {
    if (flying) return
    if (!cameFromHome || calm()) return leavePage()
    flying = true
    cameFromHome = false
    const left = watchBack()
    const leave = once(() => {
        if (!left()) leavePage()
    })
    const shown = find('story')
    const start = shown ? placeOf(shown) : middle()
    const { sky, gift, at, hole, remove } = curtain(start.size)
    let home: HTMLElement | undefined
    try {
        gift.style.transform = at(start).transform as string
        if (!shown) gift.animate({ opacity: [0, 1] }, { duration: FADE })
        await sky.animate({ opacity: [0, 1] }, { duration: FADE, fill: 'both' }).finished
        leave()
        home = await waitForGift(1200, 'home')
        if (!home) {
            await Promise.all(
                [sky, gift].map((part) => part.animate({ opacity: [1, 0] }, { duration: FADE, fill: 'both' }).finished)
            )
            return
        }
        home.style.visibility = 'hidden'
        const end = placeOf(home)
        const top = {
            x: (start.x + end.x) / 2,
            y: Math.min(start.y, end.y) - window.innerHeight * 0.12,
            size: start.size / 2,
        }
        const far = reach(end)
        sky.animate(
            [
                hole(end, far),
                { ...hole(end, far), offset: 0.15, easing: 'cubic-bezier(.65,0,.45,1)' },
                { ...hole(end, end.size * 0.7), offset: 0.86 },
                hole(end, 0),
            ],
            { duration: BACK, fill: 'both' }
        )
        await gift.animate(
            [
                { ...at(start), easing: 'ease-out' },
                { ...at(start, 0, [1.08, 0.9], -8), offset: 0.15, easing: 'cubic-bezier(.3,.5,.5,1)' },
                { ...at(top, -16), offset: 0.52, easing: 'cubic-bezier(.6,0,.9,.6)' },
                at(end, -6),
            ],
            { duration: BACK, fill: 'both' }
        ).finished
    } finally {
        leave()
        if (home) home.style.visibility = ''
        remove()
        flying = false
    }
}
