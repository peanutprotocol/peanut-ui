import { REFERRAL_V3_OFFER_COUNTRIES, REFERRAL_V3_OFFER_STOPPED } from '@/constants/referral-v3.consts'
import { showsReferralOfferLine } from '../referral-offer-line'

it.each(['AR', 'BR', 'MX', ' br '])('shows the offer line for a country in the offer list (%p)', (country) => {
    expect(showsReferralOfferLine(country, false)).toBe(true)
})

it.each(['US', 'PT', 'ES'])('hides the offer line for a country outside the offer list (%p)', (country) => {
    expect(showsReferralOfferLine(country, false)).toBe(false)
})

it.each([null, undefined, '', '  '])('hides the offer line when the country is unknown (%p)', (country) => {
    expect(showsReferralOfferLine(country, false)).toBe(false)
})

it('hides the offer line everywhere when the offer is stopped', () => {
    for (const country of REFERRAL_V3_OFFER_COUNTRIES) expect(showsReferralOfferLine(country, true)).toBe(false)
})

it('reads the stop switch and the country list from the referral v3 config by default', () => {
    expect(showsReferralOfferLine('AR')).toBe(!REFERRAL_V3_OFFER_STOPPED)
    expect(showsReferralOfferLine('US')).toBe(false)
})
