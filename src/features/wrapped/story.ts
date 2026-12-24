import type { WrappedFacts } from './facts'

// One identity per year. Extra moments can overlap, e.g. a host can also collect stamps.
export function identity(f: WrappedFacts) {
    if (f.joins) return f.invited ? 'relay' : 'host'
    if (f.cards || f.qr) {
        if (f.countries.length >= 3) return 'passport'
        if (f.cards && f.qr) return 'switch'
        if (f.purchaseDays >= 3) return f.cards ? 'tap' : 'qr'
        return 'debut'
    }
    if (f.total) return (f.bankIn && (f.cryptoIn || f.bankOut)) || (f.bankOut && f.cryptoIn) ? 'routes' : 'move'
    if (f.invited) return 'guest'
    if (f.badges) return 'collector'
    return f.joinedThisYear ? 'class' : 'encore'
}

// Public previews only accept these keys. Do not pass activity rows or profile fields to the exporter.
export const artwork = {
    relay: 'crew',
    host: 'crew',
    passport: 'world',
    switch: 'tap',
    tap: 'tap',
    qr: 'qr',
    debut: 'new',
    routes: 'bank',
    move: 'bank',
    guest: 'heart',
    collector: 'gem',
    class: 'new',
    encore: 'sun',
    mutual: 'crew',
    banana: 'banana',
    crypto: 'planet',
    thanks: 'heart',
    mate: 'mate',
} as const

export type Moment = keyof typeof artwork
export function sticker(moment: Moment): string {
    const art = artwork[moment]
    if (art === 'mate') return '/residence-stickers/ar-mate.webp'
    if (['heart', 'gem', 'sun', 'planet'].includes(art)) return `/avatars/basic/${art}.webp`
    return `/wrapped/${art}.webp`
}

export type Scene = 'cover' | 'gift' | 'count' | 'months' | 'stamps' | 'flick' | 'final' | Moment
export const isMoment = (scene: Scene): scene is Moment => Object.hasOwn(artwork, scene)

export function story(f: WrappedFacts): Scene[] {
    const primary = identity(f)
    const scenes: Scene[] = ['cover', 'gift', primary]
    if (f.invited && primary !== 'guest') scenes.push('thanks')
    if (f.mutual) scenes.push('mutual')
    if (f.total > 1) scenes.push('count')
    if (f.total >= 18) scenes.push('banana')
    if (f.cryptoIn >= 5 && f.cryptoIn * 3 >= f.total) scenes.push('crypto')
    if (f.months.filter(Boolean).length >= 2) scenes.push('months')
    if (f.countries.length) scenes.push('stamps')
    if (f.countries.includes('AR')) scenes.push('mate')
    if (f.qr >= 3 && f.qr > f.cards && primary !== 'qr') scenes.push('qr')
    if (f.cards >= 3 && f.cards > f.qr && primary !== 'tap') scenes.push('tap')
    if (f.badges && primary !== 'collector') scenes.push('collector')
    return [...scenes, 'flick', 'final']
}
