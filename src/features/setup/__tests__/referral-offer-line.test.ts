import { showsReferralOfferLine } from '../referral-offer-line'

// local times, as the person's own calendar day decides
const inside = new Date(2026, 11, 15, 12)

it('hides the offer line when the offer is stopped', () => {
    expect(showsReferralOfferLine(inside, true, false)).toBe(true)
    expect(showsReferralOfferLine(inside, true, true)).toBe(false)
})

it('hides the offer line until the money switch is on', () => {
    expect(showsReferralOfferLine(inside, false, false)).toBe(false)
})

it.each([
    ['the day before the season starts', new Date(2026, 10, 29, 23, 59), false],
    ['the first day of the season', new Date(2026, 10, 30, 0, 0), true],
    ['inside the offer', inside, true],
    ['the last day of the offer, late at night', new Date(2027, 0, 7, 23, 59), true],
    ['the day after the offer ends', new Date(2027, 0, 8, 0, 0), false],
])('on %s the offer line shows: %p', (_label, now, expected) => {
    expect(showsReferralOfferLine(now, true, false)).toBe(expected)
})
