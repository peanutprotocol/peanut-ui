import { localeHref } from '../LocaleSwitcher'

// a client component: node:crypto (the card seal, reached through page metadata) breaks its bundle
jest.mock('@/features/social-preview/seal', () => {
    throw new Error('the card seal is server-only')
})

describe('localeHref', () => {
    it('swaps the locale segment and keeps the rest of the path', () => {
        expect(localeHref('/es-419/help', 'pt-br')).toBe('/pt-br/help')
        expect(localeHref('/en/help/passkeys', 'es-419')).toBe('/es-419/help/passkeys')
        expect(localeHref('/pt-br/send-money-from/spain/to/brazil', 'en')).toBe('/en/send-money-from/spain/to/brazil')
    })

    it('sends English marketing routes to the /en prefix, not to bare /', () => {
        // Only the landing lives at '/', every other marketing route is prefixed.
        expect(localeHref('/es-419/pricing', 'en')).toBe('/en/pricing')
    })

    it('maps the landing between locales, sending English switches to /lp so signed-in users stay on the landing page', () => {
        expect(localeHref('/', 'es-419')).toBe('/es-419')
        expect(localeHref('/', 'pt-br')).toBe('/pt-br')
        expect(localeHref('/es-419', 'en')).toBe('/lp')
        expect(localeHref('/zh-hans', 'en')).toBe('/lp')
        expect(localeHref('/pt-br', 'es-419')).toBe('/es-419')
    })

    it('is idempotent for the current locale', () => {
        expect(localeHref('/es-419/help', 'es-419')).toBe('/es-419/help')
        expect(localeHref('/', 'en')).toBe('/lp')
        expect(localeHref('/lp', 'en')).toBe('/lp')
    })

    it('falls back to the landing for paths with no localized twin', () => {
        // /lp, /exchange are English-only — never invent /es-419/lp.
        for (const path of ['/lp', '/exchange', '/careers']) {
            expect(localeHref(path, 'es-419')).toBe('/es-419')
            expect(localeHref(path, 'en')).toBe('/lp')
        }
    })

    it('does not treat a username as a locale', () => {
        // peanut.me/{username} is the recipient catch-all, not a marketing route.
        expect(localeHref('/kushagrasarathe', 'pt-br')).toBe('/pt-br')
        expect(localeHref('/es-es/help', 'es-419')).toBe('/es-419')
    })

    it('treats restored es-ar as a real locale segment', () => {
        expect(localeHref('/es-ar/help', 'es-419')).toBe('/es-419/help')
        expect(localeHref('/es-419/help', 'es-ar')).toBe('/es-ar/help')
        expect(localeHref('/', 'es-ar')).toBe('/es-ar')
    })

    it('tolerates trailing slashes and double slashes', () => {
        expect(localeHref('/es-419/help/', 'en')).toBe('/en/help')
        expect(localeHref('//es-419//help', 'en')).toBe('/en/help')
    })

    it('switches calculator routes between /tools/{slug} and /{locale}/tools/{slug}, sending zh-hans to /zh-hans', () => {
        expect(localeHref('/tools/argentina-tourist-payment-calculator', 'es-ar')).toBe(
            '/es-ar/tools/argentina-tourist-payment-calculator'
        )
        expect(localeHref('/tools/argentina-tourist-payment-calculator', 'es-419')).toBe(
            '/es-419/tools/argentina-tourist-payment-calculator'
        )
        expect(localeHref('/tools/argentina-tourist-payment-calculator', 'pt-br')).toBe(
            '/pt-br/tools/argentina-tourist-payment-calculator'
        )
        expect(localeHref('/tools/argentina-tourist-payment-calculator', 'en')).toBe(
            '/tools/argentina-tourist-payment-calculator'
        )
        expect(localeHref('/tools/argentina-tourist-payment-calculator', 'zh-hans')).toBe('/zh-hans')

        expect(localeHref('/es-ar/tools/brazil-pix-tourist-calculator', 'en')).toBe(
            '/tools/brazil-pix-tourist-calculator'
        )
        expect(localeHref('/es-ar/tools/brazil-pix-tourist-calculator', 'pt-br')).toBe(
            '/pt-br/tools/brazil-pix-tourist-calculator'
        )
        expect(localeHref('/pt-br/tools/freelancer-usd-salary-calculator', 'zh-hans')).toBe('/zh-hans')
    })
})
