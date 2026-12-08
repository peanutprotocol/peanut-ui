import { showsReferralOfferLine } from '../referral-offer-line'

// UTC instants matching the API's UTC-3 season bounds (REFERRAL_SEASON_1)
const inside = new Date('2026-12-15T15:00:00Z')

it('hides the offer line when the offer is stopped', () => {
    expect(showsReferralOfferLine(inside, true, false)).toBe(true)
    expect(showsReferralOfferLine(inside, true, true)).toBe(false)
})

it('hides the offer line until the money switch is on', () => {
    expect(showsReferralOfferLine(inside, false, false)).toBe(false)
})

it.each([
    ['just before the season starts (UTC-3)', new Date('2026-11-30T02:59:59Z'), false],
    ['at season start (UTC-3)', new Date('2026-11-30T03:00:00Z'), true],
    ['inside the offer', inside, true],
    ['after UTC midnight on Jan 8 while still Jan 7 in UTC-3', new Date('2027-01-08T02:59:59Z'), true],
    ['at the API cutoff (2027-01-08 00:00 UTC-3)', new Date('2027-01-08T03:00:00Z'), false],
])('on %s the offer line shows: %p', (_label, now, expected) => {
    expect(showsReferralOfferLine(now, true, false)).toBe(expected)
})
