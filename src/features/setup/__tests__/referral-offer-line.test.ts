import { REFERRAL_V3_OFFER_COUNTRIES } from '@/constants/referral-v3.consts'
import { showsReferralOfferLine } from '../referral-offer-line'

// local times, as the person's own calendar day decides
const inside = new Date(2026, 11, 15, 12)

it.each(['AR', 'BR', 'MX', ' br '])('shows the offer line for a country in the offer list (%p)', (country) => {
    expect(showsReferralOfferLine(country, inside, false)).toBe(true)
})

it.each(['US', 'PT', 'ES'])('hides the offer line for a country outside the offer list (%p)', (country) => {
    expect(showsReferralOfferLine(country, inside, false)).toBe(false)
})

it.each([null, undefined, '', '  '])('hides the offer line when the country is unknown (%p)', (country) => {
    expect(showsReferralOfferLine(country, inside, false)).toBe(false)
})

it('hides the offer line everywhere when the offer is stopped', () => {
    for (const country of REFERRAL_V3_OFFER_COUNTRIES) expect(showsReferralOfferLine(country, inside, true)).toBe(false)
})

it.each([
    ['the day before the season starts', new Date(2026, 10, 29, 23, 59), false],
    ['the first day of the season', new Date(2026, 10, 30, 0, 0), true],
    ['inside the offer', inside, true],
    ['the last day of the offer, late at night', new Date(2027, 0, 7, 23, 59), true],
    ['the day after the offer ends', new Date(2027, 0, 8, 0, 0), false],
])('on %s the offer line shows: %p', (_label, now, expected) => {
    expect(showsReferralOfferLine('AR', now, false)).toBe(expected)
})
