import type { WrappedFacts } from '../facts'
import { collect, countryArt, countryOptions, duration, identity, isMoment, story, sticker } from '../story'
import { quiet } from '../testFixtures'

it.each<[string, Partial<WrappedFacts>]>([
    ['relay', { joins: 1, invited: true, cards: 3 }],
    ['host', { joins: 1 }],
    ['passport', { countries: ['AR', 'BR', 'US'], qr: 5 }],
    ['switch', { cards: 1, qr: 1 }],
    ['tap', { cards: 4, purchaseDays: 3 }],
    ['qr', { qr: 4, purchaseDays: 3 }],
    ['debut', { qr: 1 }],
    ['routes', { bankIn: 1, bankOut: 1, total: 2 }],
    ['move', { total: 1 }],
    ['guest', { invited: true }],
    ['collector', { badges: 1 }],
    ['class', { joinedThisYear: true }],
    ['encore', {}],
])('gives %s a shareable identity without a game score', (name, input) => {
    const facts = { ...quiet, ...input }
    expect(identity(facts)).toBe(name)
    expect(story(facts).slice(0, 2)).toEqual(['gift', name])
})

it('never invents friends, stamps or a first purchase', () => {
    expect(story(quiet)).toEqual(['gift', 'encore', 'wish', 'toss', 'hello'])
    expect(story({ ...quiet, joinedThisYear: true })).toEqual(['gift', 'class', 'wish', 'toss', 'hello'])
    expect(story({ ...quiet, total: 1, peers: 1 })).toEqual(['gift', 'move', 'wish', 'toss', 'hello'])
    expect(story({ ...quiet, total: 1, bankIn: 1, invited: true, badges: 1 })).toEqual([
        'gift',
        'move',
        'thanks',
        'collector',
        'wish',
        'toss',
        'hello',
    ])
    expect(story({ ...quiet, joinedThisYear: true, invited: true, badges: 1 })).toEqual([
        'gift',
        'class',
        'guest',
        'collector',
        'wish',
        'toss',
        'hello',
    ])
    expect(duration('wish')).toBe(0)
    expect(duration('hello')).toBe(0)
})

it('uses the single payment sticker in place of a second country slide', () => {
    const facts = { ...quiet, joinedThisYear: true, total: 1, cards: 1, countries: ['AR'] }
    const slides = story(facts)
    expect(slides).toEqual(['gift', 'debut', 'wish', 'toss', 'hello'])
    expect(collect(slides, facts.countries)).toEqual([
        { from: 'debut', country: 'AR', src: '/residence-stickers/ar-mate.webp' },
    ])
    expect(collect(slides, ['XX'])[0].src).toBe(sticker('debut'))
})
it('protects the export boundary when several interests overlap', () => {
    const rich = {
        ...quiet,
        total: 36,
        months: [17, 19],
        cryptoIn: 18,
        countries: ['AR'],
        mutual: true,
        invited: true,
        joins: 2,
    }
    expect(story(rich).filter(isMoment)).toEqual(['crypto', 'mate', 'banana', 'thanks', 'relay', 'mutual', 'coupon'])
    expect(story({ ...quiet, total: 17 })).not.toContain('banana')
})

it('never loses a sticker on a wrong guess or a skipped game', () => {
    const slides = story({ ...quiet, total: 2, bankIn: 2 }, 'late')
    const result = collect(slides, [])
    expect(result.map((item) => item.src)).toEqual([sticker('move'), sticker('late')])
    expect(result.map((item) => item.from)).toEqual(['move', 'late'])
    expect(collect(story(quiet), [])).toHaveLength(1)
    expect(duration('toss')).toBe(0)
    expect(duration('quiz')).toBe(0)
})
it('includes the right answer once even if there were only two countries', () => {
    for (let i = 2; i < 40; i++) {
        const options = countryOptions(i)
        expect(new Set(options).size).toBe(3)
        expect(options).toContain(i)
        expect(Math.min(...options)).toBeGreaterThan(0)
    }
})
it('selects evidenced dual weeks and preserves distinct sticker sources under the cap', () => {
    const countries = ['AR', 'BR', 'US', 'FR', 'ES', 'DE', 'CA', 'JP', 'MX', 'PT', 'CH', 'IS']
    const weeks = Array.from({ length: 3 }, (_, i) => ({ start: '2026-02-0' + i, countries: ['AR'], dual: true }))
    const f = { ...quiet, weeks, countries, mutual: true, invited: true, joins: 2, qr: 24, cards: 20, total: 44 }
    expect(identity(f)).toEqual('dual')
    expect(story({ ...f, weeks: weeks.slice(0, 2) })).not.toContain('dual')
    const list = collect(story(f), countries)
    expect(list.length).toBe(10)
    expect(new Set(list.map((item) => item.src)).size).toBe(10)
    expect(list.map((item) => item.from)).toEqual(
        expect.arrayContaining(['dual', 'mate', 'relay', 'mutual', 'thanks', 'banana'])
    )
    expect(list.some((item) => item.src.includes('undefined'))).toBe(false)
})
it('requires distinct regular days and enough deposits for onchain copy', () => {
    expect(story({ ...quiet, repeatVisits: 5, total: 5 })).not.toContain('regular')
    expect(identity({ ...quiet, repeatVisits: 6, total: 6 })).toBe('regular')
    expect(story({ ...quiet, cryptoIn: 5, total: 50 })).not.toContain('crypto')
    expect(identity({ ...quiet, cryptoIn: 12, total: 36 })).toBe('crypto')
})
it('asks for the country count before any page shows the countries', () => {
    const weeks = Array.from({ length: 3 }, (_, i) => ({ start: '2026-02-0' + i, countries: ['AR'], dual: true }))
    const dual = { ...quiet, weeks, countries: ['AR', 'US'], qr: 3, cards: 3, total: 6 }
    expect(story(dual).slice(0, 6)).toEqual(['gift', 'quiz', 'stamps', 'currencies', 'weeks', 'dual'])
    const passport = story({ ...dual, countries: ['AR', 'BR', 'US'], weeks: weeks.slice(0, 2) })
    expect(passport.slice(0, 5)).toEqual(['gift', 'passport', 'quiz', 'stamps', 'weeks'])
    // One country has no quiz, so the pesos and dollars joke still opens the story.
    expect(story({ ...dual, countries: ['AR'] }).slice(0, 5)).toEqual(['gift', 'currencies', 'weeks', 'dual', 'stamps'])
})
it('shows a flag for a country without a sticker but never collects it', () => {
    expect(countryArt('AR')).toBe('/residence-stickers/ar-mate.webp')
    expect(countryArt('IS')).toBe('/flags/is.svg')
    // QZ is a private code that card payments can carry. It has no flag file.
    expect(countryArt('QZ')).toBeNull()
    const facts = { ...quiet, total: 4, cards: 4, purchaseDays: 4, countries: ['AR', 'BR', 'IS'] }
    expect(collect(story(facts), facts.countries).some((item) => item.src.includes('/flags/'))).toBe(false)
})
