import type { WrappedFacts } from '../facts'
import { identity, isMoment, story } from '../story'

const quiet: WrappedFacts = {
    total: 0,
    months: Array(12).fill(0),
    activeDays: 0,
    purchaseDays: 0,
    countries: [],
    cards: 0,
    qr: 0,
    bankIn: 0,
    bankOut: 0,
    cryptoIn: 0,
    peers: 0,
    mutual: false,
    joins: 0,
    invited: false,
    badges: 0,
    joinedThisYear: false,
}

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
    expect(story(facts).filter(isMoment)[0]).toBe(name)
})

it('never invents friends, stamps or a first purchase', () => {
    expect(story(quiet)).toEqual(['cover', 'gift', 'encore', 'flick', 'final'])
    expect(story({ ...quiet, total: 1, peers: 1 })).toEqual(['cover', 'gift', 'move', 'flick', 'final'])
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
    expect(story(rich).filter(isMoment)).toEqual(['relay', 'thanks', 'mutual', 'banana', 'crypto', 'mate'])
    expect(story({ ...quiet, total: 17 })).not.toContain('banana')
})
