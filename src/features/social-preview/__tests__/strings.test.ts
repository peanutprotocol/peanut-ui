/** @jest-environment node */
import en from '@/i18n/app/messages/en.marketing.json'
import es419 from '@/i18n/app/messages/es-419.marketing.json'
import esAR from '@/i18n/app/messages/es-AR.marketing.json'
import ptBR from '@/i18n/app/messages/pt-BR.marketing.json'
import { KNERD_CHARSET } from '../format'
import { cardStrings, fillIn, resolveCardStrings, type Catalogs, type StringKind } from '../strings'
import { CARD_LOCALES } from '../types'

const REAL: Catalogs = {
    en: en.socialPreview,
    'es-419': es419.socialPreview,
    'es-AR': esAR.socialPreview,
    'pt-BR': ptBR.socialPreview,
}
const KINDS = Object.keys(en.socialPreview).filter((key) => key !== 'common') as StringKind[]

// a full catalog for one language, built from the real English shape
const fixture = (tag: string) => ({
    common: { footer: `${tag} footer`, openPeanut: `${tag} open`, monthsShort: `${tag} months` },
    default: { pair1: { label: `${tag} l1`, word: `${tag} W1` }, pair2: { label: `${tag} l2`, word: `${tag} W2` } },
    page: en.socialPreview.page,
    blog: {
        chip: `${tag} chip`,
        tags: {
            earn: { kicker: `${tag} K1` },
            rewards: { kicker: `${tag} K2` },
            brazil: { kicker: `${tag} K3` },
            card: { kicker: `${tag} K4` },
        },
    },
    profile: { lead: `${tag} lead`, with: `${tag} with`, title: `${tag} title`, description: `${tag} description` },
    invite: { intro: `${tag} intro`, word: `${tag} W`, cta: `${tag} cta`, title: `${tag} title` },
    badge: {
        kickerTop: `${tag} K1`,
        kickerBottom: `${tag} K2`,
        line: `${tag} line`,
        cta: `${tag} cta`,
        title: `${tag} title`,
        description: `${tag} description`,
    },
    claim: { kicker: `${tag} K`, intro: `${tag} intro`, cta: `${tag} cta`, title: `${tag} title` },
    claimClosed: {
        claimedTitle: `${tag} claimed`,
        cancelledTitle: `${tag} cancelled`,
        sentOn: `${tag} sent on`,
        sentBy: `${tag} sent by`,
    },
    receipt: {
        from: `${tag} from`,
        to: `${tag} to`,
        date: `${tag} date`,
        total: `${tag} total`,
        paid: `${tag} paid`,
        title: `${tag} title`,
        titleNoPayer: `${tag} title no payer`,
        description: `${tag} description`,
    },
    request: {
        intro: `${tag} intro`,
        cta: `${tag} cta`,
        ctaSub: `${tag} sub`,
        title: `${tag} title`,
        description: `${tag} description`,
    },
    pot: {
        intro: `${tag} intro`,
        goal: `${tag} goal`,
        payersOne: `${tag} one`,
        payersOther: `${tag} other`,
        cta: `${tag} cta`,
        title: `${tag} title`,
        titleNoGoal: `${tag} title no goal`,
        description: `${tag} description`,
    },
    requestClosed: { title: `${tag} closed`, line: `${tag} line` },
})
const fixtureCatalogs = (): Catalogs => ({
    en: fixture('en'),
    'es-419': fixture('es419'),
    'es-AR': { common: { footer: 'esAR footer' }, default: { pair2: { label: 'esAR l2' } } },
    'pt-BR': fixture('ptBR'),
})
const lines = (strings: object) => JSON.stringify(strings)

describe('whole-card fallback', () => {
    it('uses a complete set as it is', () => {
        const { locale, strings } = resolveCardStrings('default', 'pt-BR', fixtureCatalogs())
        expect(locale).toBe('pt-BR')
        expect(lines(strings)).not.toMatch(/"en |"es419 /)
    })

    it('draws es-AR from its own lines over es-419, as the app catalogs resolve it', () => {
        const { locale, strings } = resolveCardStrings('default', 'es-AR', fixtureCatalogs())
        expect(locale).toBe('es-AR')
        expect(strings.common.footer).toBe('esAR footer')
        expect(strings.card.pair2.label).toBe('esAR l2')
        expect(strings.card.pair1.label).toBe('es419 l1')
    })

    it('gives English for every line when pt-BR misses one line', () => {
        const catalogs = fixtureCatalogs()
        delete (catalogs['pt-BR'].default!.pair2 as { word?: string }).word
        const { locale, strings } = resolveCardStrings('default', 'pt-BR', catalogs)
        expect(locale).toBe('en')
        expect(lines(strings)).not.toContain('ptBR')
        expect(strings.card.pair2.word).toBe('en W2')
    })

    it('treats an empty line as missing', () => {
        const catalogs = fixtureCatalogs()
        catalogs['es-419'].common!.footer = ' '
        expect(cardStrings('default', 'es-419', catalogs)).toBeNull()
        expect(resolveCardStrings('default', 'es-419', catalogs).locale).toBe('en')
    })

    it('gives English for every line, es-AR ones included, when es-419 misses a line es-AR does not override', () => {
        const catalogs = fixtureCatalogs()
        delete (catalogs['es-419'].common as { monthsShort?: string }).monthsShort
        const { locale, strings } = resolveCardStrings('default', 'es-AR', catalogs)
        expect(locale).toBe('en')
        expect(lines(strings)).not.toMatch(/esAR|es419/)
    })

    it('falls from es-AR to es-419 when the es-AR set is incomplete', () => {
        const catalogs = fixtureCatalogs()
        // an es-AR line set to empty wins over es-419 in the merge and leaves es-AR incomplete
        catalogs['es-AR'].default = { pair1: { word: '' } }
        const { locale, strings } = resolveCardStrings('default', 'es-AR', catalogs)
        expect(locale).toBe('es-419')
        expect(lines(strings)).not.toMatch(/esAR|"en /)
    })
})

describe('shipped catalogs', () => {
    it.each(CARD_LOCALES.flatMap((locale) => KINDS.map((kind) => [kind, locale] as const)))(
        '%s is complete in %s',
        (kind, locale) => {
            expect(cardStrings(kind, locale, REAL)).not.toBeNull()
        }
    )

    // Knerd lacks ¿ ¡ – — … £ ₱ ·, and the renderer drops a whole word to
    // Montserrat for one missing glyph, so a translation must not reach a card
    // with one (plan section 1.6, glyph safety)
    it('keeps every Knerd word inside the Knerd character set', () => {
        const knerdWords: string[] = []
        const walk = (node: unknown, key = '') => {
            if (typeof node === 'string') {
                if (/^(word|kicker)/.test(key)) knerdWords.push(node)
            } else if (node && typeof node === 'object') {
                for (const [k, v] of Object.entries(node)) walk(v, k)
            }
        }
        Object.values(REAL).forEach((catalog) => walk(catalog))
        expect(knerdWords.length).toBeGreaterThan(0)
        const outside = knerdWords.filter((word) => [...word.toUpperCase()].some((ch) => !KNERD_CHARSET.has(ch)))
        expect(outside).toEqual([])
    })
})

describe('fillIn', () => {
    it('puts each value into its placeholder and leaves unknown ones as they are', () => {
        expect(fillIn('{name} desbloqueó {badge} en Peanut', { name: 'konrad', badge: 'Foodie' })).toBe(
            'konrad desbloqueó Foodie en Peanut'
        )
        expect(fillIn('{name} and {other}', { name: 'ana' })).toBe('ana and {other}')
    })
})
