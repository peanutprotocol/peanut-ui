import { eligibleForWrapped, showWrappedEntry, showWrappedReplay } from '../season'

it('offers the story on Home in December and January only to people who had a 2026 account', () => {
    const member = '2024-06-02T00:00:00Z'
    expect(showWrappedEntry(member, Date.UTC(2026, 10, 30))).toBe(false)
    expect(showWrappedEntry(member, Date.UTC(2026, 11, 24))).toBe(true)
    expect(showWrappedEntry(member, Date.UTC(2027, 0, 31))).toBe(true)
    expect(showWrappedEntry(member, Date.UTC(2027, 1, 1))).toBe(false)
    expect(showWrappedEntry('2027-01-01T00:00:00Z', Date.UTC(2027, 0, 3))).toBe(false)
    expect(eligibleForWrapped()).toBe(false)
    expect(eligibleForWrapped('invalid')).toBe(false)
    expect(eligibleForWrapped('2026-12-31T23:59:59Z')).toBe(true)
})

it('keeps replay in the menu after Home discovery ends', () => {
    const member = '2026-11-24T05:23:00Z'
    expect(showWrappedReplay(member, Date.UTC(2026, 10, 30))).toBe(false)
    expect(showWrappedReplay(member, Date.UTC(2027, 1, 1))).toBe(true)
    expect(showWrappedReplay('2027-01-01T00:00:00Z', Date.UTC(2027, 0, 3))).toBe(false)
})
