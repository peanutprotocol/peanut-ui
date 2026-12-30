import { RESIDENCE_STICKERS, RESIDENCE_STICKER_DIR } from '@/components/Setup/components/residence-stickers.consts'
import { addressCountryAlpha3 } from '@/components/AddWithdraw/bank-corridors'
import { getFlagUrl } from '@/constants/countryCurrencyMapping'
import { WRAPPED_BADGE } from '@/constants/badges.consts'
import type { WrappedFacts, WrappedProfile } from './facts'

export const roles = ['late', 'planner', 'podcast', 'snacks', 'ghost', 'optimist'] as const
export type Role = (typeof roles)[number]
export const isRole = (id: string): id is Role => roles.some((role) => role === id)
export function dualWeeks(f: WrappedFacts) {
    return f.weeks?.filter((week) => week.dual).length ?? 0
}
function onchain(f: WrappedFacts) {
    return f.cryptoIn >= 5 && f.cryptoIn * 3 >= f.total
}

// Prefer a distinctive repeated habit. Other true highlights get their own cards.
export function identity(f: WrappedFacts) {
    if (dualWeeks(f) >= 3) return 'dual'
    if (onchain(f) && f.cryptoIn >= 12) return 'crypto'
    if ((f.repeatVisits ?? 0) >= 6) return 'regular'
    if (f.joins) return f.invited ? 'relay' : 'host'
    if (f.cards || f.qr) {
        if (f.countries.length >= 3) return 'passport'
        if (f.cards && f.qr) return 'switch'
        if (f.purchaseDays >= 3) return f.cards ? 'tap' : 'qr'
        // "Just getting a taste" is not true for a member whose year was transfers and deposits.
        if ((f.cards + f.qr) * 2 >= f.total) return 'debut'
    }
    if (f.mutual) return 'mutual'
    if (f.total) return (f.bankIn && (f.cryptoIn || f.bankOut)) || (f.bankOut && f.cryptoIn) ? 'routes' : 'move'
    if (f.invited) return 'guest'
    if (f.badges) return 'collector'
    return f.joinedThisYear ? 'class' : 'encore'
}

const artwork = {
    relay: 'crew',
    host: 'crew',
    passport: 'world',
    switch: 'tap',
    tap: 'tap',
    qr: 'qr',
    debut: 'new',
    routes: 'bank',
    move: 'bank',
    guest: 'invite',
    collector: 'star',
    class: 'new',
    encore: 'wave',
    mutual: 'splitter',
    banana: 'banana',
    crypto: 'rocket',
    thanks: 'invite',
    mate: 'mate',
    dual: 'bank',
    regular: 'coffee',
    coupon: 'coffee',
    late: 'alarm-clock',
    planner: 'avatar-hat',
    podcast: 'shhhhh',
    ghost: 'ghost',
    optimist: 'sun',
    snacks: 'foodie',
} as const
export type Moment = keyof typeof artwork
export function sticker(moment: Moment): string {
    const art = artwork[moment]
    if (art === 'mate') return '/residence-stickers/ar-mate.webp'
    if (art === 'star' || art === 'ghost' || art === 'sun') return '/avatars/basic/' + art + '.webp'
    return '/wrapped/' + art + '.webp'
}
export function stamp(country: string) {
    const file = RESIDENCE_STICKERS[country]?.[0]
    return file ? RESIDENCE_STICKER_DIR + '/' + file : null
}
// For the country grids only: a flag is not a sticker to collect. Card payments can
// carry a private code with no flag file, and a missing image breaks the saved poster.
export function countryArt(country: string) {
    return stamp(country) ?? (addressCountryAlpha3(country) ? getFlagUrl(country) : null)
}
export const wishes = ['trips', 'tacos', 'coffee'] as const
export type Wish = (typeof wishes)[number]
export type WishDesign = { wish?: Wish; face: string; souvenir: string }
export const wishArt: Record<Wish, string> = {
    trips: sticker('passport'),
    tacos: '/residence-stickers/mx-taco.webp',
    coffee: sticker('regular'),
}

export type Scene =
    | 'gift'
    | 'wish'
    | 'hello'
    | 'currencies'
    | 'weeks'
    | 'quiz'
    | 'count'
    | 'months'
    | 'stamps'
    | 'transfers'
    | 'role'
    | 'album'
    | 'toss'
    | 'final'
    | 'awards'
    | Moment
export const isMoment = (scene: Scene): scene is Moment => Object.hasOwn(artwork, scene)

/** The badge for the member's title. The four titles for a year without payments or friends brought have none. */
export function badgeCode(f: WrappedFacts) {
    const title = identity(f)
    if (title === 'guest' || title === 'collector' || title === 'class' || title === 'encore') return null
    return `${WRAPPED_BADGE}${title.toUpperCase() as Uppercase<typeof title>}` as const
}

/** The title of the Wrapped badge on the member's profile: WRAPPED_2026_HOST is 'host'. */
export function badgeTitle(badges: WrappedProfile['user']['badges']): Moment | undefined {
    const badge = badges?.find((b) => b.isVisible !== false && b.code.startsWith(WRAPPED_BADGE))
    const title = badge?.code.slice(WRAPPED_BADGE.length).toLowerCase()
    return title && Object.hasOwn(artwork, title) ? (title as Moment) : undefined
}

export function story(f: WrappedFacts, role?: Role): Scene[] {
    const primary = identity(f)
    const scenes: Scene[] = ['gift']
    if (f.joinedThisYear && !f.total && primary !== 'class') scenes.push('class')
    if (primary === 'dual') scenes.push('currencies', 'weeks')
    scenes.push(primary)
    if (f.countries.length > 1) scenes.push('quiz')
    // In a one-payment story the payment card itself shows the country sticker.
    const short = f.total <= 1
    if (f.countries.length && (!short || primary !== 'debut')) scenes.push('stamps')
    if (primary !== 'dual' && f.weeks?.some((w) => w.countries.length) && f.weeks.length >= 2) scenes.push('weeks')
    if (!short && f.countries.includes('AR')) scenes.push('mate')
    if (onchain(f) && primary !== 'crypto') scenes.push('crypto')
    if ((f.repeatVisits ?? 0) >= 6 && primary !== 'regular') scenes.push('regular')
    if (f.qr >= 3 && primary !== 'qr') scenes.push('qr')
    if (f.cards >= 3 && primary !== 'tap' && primary !== 'switch') scenes.push('tap')
    // The banana receipt counts the moves itself.
    if (f.total > 1 && f.total < 18) scenes.push('count')
    if (f.months.filter(Boolean).length >= 2) scenes.push('months')
    if (f.total >= 18) scenes.push('banana')
    if (f.invited && primary !== 'guest') scenes.push('thanks')
    if (f.joins && primary !== 'relay' && primary !== 'host') scenes.push(f.invited ? 'relay' : 'host')
    if (f.sent && f.received) scenes.push('transfers')
    if (f.mutual) {
        if (primary !== 'mutual') scenes.push('mutual')
        scenes.push('coupon')
    }
    if (f.badges && primary !== 'collector') scenes.push('collector')
    if (short) return [...scenes, 'wish', 'toss', 'hello']
    if (scenes.length <= 6) {
        scenes.push('role')
        if (role) scenes.push(role)
    }
    return [...scenes, 'album', 'toss', 'final', 'awards']
}

export type Keepsake = { src: string; from: Scene } & ({ moment: Moment } | { country: string })
// Reserve room for social and earned moments, even on a long passport.
export function collect(slides: Scene[], countries: string[]): Keepsake[] {
    const picks = new Map<string, Keepsake>()
    const add = (item: Keepsake) => {
        if (!picks.has(item.src)) picks.set(item.src, item)
    }
    slides.forEach((scene) => {
        if (scene === 'debut' && countries.length === 1 && !slides.includes('stamps')) {
            const src = stamp(countries[0])
            if (src) {
                add({ src, country: countries[0], from: scene })
                return
            }
        }
        if (isMoment(scene)) add({ src: sticker(scene), moment: scene, from: scene })
    })
    for (const country of countries) {
        const src = stamp(country)
        if (src) add({ src, country, from: 'stamps' })
    }
    const priority = (item: Keepsake) => {
        if (item.from === slides.find(isMoment)) return 0
        if ('country' in item) return 3
        if (['mutual', 'thanks', 'host', 'relay', 'collector', 'banana', 'mate'].includes(item.moment)) return 1
        return 2
    }
    return Array.from(picks.values())
        .sort((a, b) => priority(a) - priority(b))
        .slice(0, 10)
        .sort((a, b) => slides.indexOf(a.from) - slides.indexOf(b.from))
}

export function countryOptions(count: number) {
    const start = Math.max(1, count - (count % 3))
    return [start, start + 1, start + 2]
}

export function duration(scene: Scene) {
    switch (scene) {
        case 'gift':
        case 'wish':
        case 'hello':
        case 'role':
        case 'final':
        case 'awards':
        case 'quiz':
        case 'toss':
        case 'album':
            return 0
        case 'currencies':
            return 3600
        // Counted from the moment the receipt is printed.
        case 'banana':
            return 5000
        case 'weeks':
        case 'stamps':
            return 9600
        default:
            return 7600
    }
}
