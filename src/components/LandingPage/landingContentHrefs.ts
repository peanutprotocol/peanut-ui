/**
 * Canonical English homepage content links. Server components resolve these to
 * their locale owner via contentHrefsFor (landingContentHrefs.server.ts);
 * client-reachable consumers receive the resolved map as a prop.
 */
export const EN_LANDING_CONTENT_HREFS = {
    pricing: '/en/pricing',
    whatAreDigitalDollars: '/en/help/what-are-digital-dollars',
    verification: '/en/help/verification',
    passkeys: '/en/help/passkeys',
    securityCustody: '/en/help/security-custody',
    feesPricing: '/en/help/fees-pricing',
    supportedGeographies: '/en/help/supported-geographies',
    sendEurosArgentina: '/en/help/send-euros-argentina',
    stablecoinBalanceVisaMerchants: '/en/blog/stablecoin-balance-visa-merchants',
    help: '/en/help',
    depositBank: '/en/help/deposit-bank',
    wiseComparison: '/en/compare/peanut-vs-wise',
    paypalComparison: '/en/compare/peanut-vs-paypal',
    securityDisclosure: '/en/help/security-disclosure',
}

export type LandingContentHrefs = Record<keyof typeof EN_LANDING_CONTENT_HREFS, string>

export type LandingContentHrefKey = keyof LandingContentHrefs

export type LandingMarqueeHrefs = Pick<
    LandingContentHrefs,
    | 'pricing'
    | 'whatAreDigitalDollars'
    | 'sendEurosArgentina'
    | 'stablecoinBalanceVisaMerchants'
    | 'supportedGeographies'
    | 'securityCustody'
    | 'help'
>

export type NoFeesHrefs = Pick<LandingContentHrefs, 'wiseComparison' | 'paypalComparison'>
