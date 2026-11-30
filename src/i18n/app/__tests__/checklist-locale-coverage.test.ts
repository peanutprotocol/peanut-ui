import { APP_LOCALES } from '../config'
import { loadMessages } from '../messages'

/**
 * Every string GettingStartedChecklist renders, resolved through the real
 * loader, for every locale.
 *
 * es-AR is a deltas-only file layered over es-419, so a key it does not
 * restate is not a missing key — but "it inherits" is a claim worth executing
 * rather than asserting. Review has twice read the es-AR diff alone and
 * concluded these were missing.
 */
const CHECKLIST_KEYS = [
    'welcomeTitle',
    'welcomeTitleSpoken',
    'welcomeBody',
    'progress',
    'createAccount',
    'createAccountDone',
    'addMoney',
    'addMoneyRoutes',
    'addMoneyRoutesNoBank',
    'addMoneyDone',
    'addMoneyStandingAccounts',
    'verifyIdentity',
    'verifyIdentityNote',
    'verifyIdentityDone',
    'documentsInReview',
    'continueIdCheck',
    'selfieRetake',
    'rowStatus',
    'firstPayment',
    'firstPaymentCardNote',
    'firstPaymentQrNote',
    'firstPaymentCardOnlyNote',
    'firstPaymentHeldCardNote',
    'firstPaymentHeldCardQrNote',
    'hide',
] as const

describe('getting-started checklist copy resolves in every locale', () => {
    it.each(APP_LOCALES.map((locale) => [locale]))('%s', async (locale) => {
        const messages = await loadMessages(locale)
        const gettingStarted = (messages as unknown as Record<string, any>).home.gettingStarted

        for (const key of CHECKLIST_KEYS) {
            expect(typeof gettingStarted[key]).toBe('string')
            expect(gettingStarted[key].length).toBeGreaterThan(0)
            // a raw key path leaking through as copy is the failure mode here
            expect(gettingStarted[key]).not.toContain('gettingStarted.')
        }
    })

    it('es-AR inherits the keys it does not restate, rather than losing them', async () => {
        const esAR = (await loadMessages('es-AR')) as unknown as Record<string, any>
        const es419 = (await loadMessages('es-419')) as unknown as Record<string, any>

        expect(esAR.home.gettingStarted.addMoneyRoutes).toBe(es419.home.gettingStarted.addMoneyRoutes)
        expect(esAR.home.gettingStarted.verifyIdentityNote).toBe(es419.home.gettingStarted.verifyIdentityNote)
        // and its own delta still wins where it does restate one
        expect(esAR.home.gettingStarted.firstPaymentCardNote).not.toBe(es419.home.gettingStarted.firstPaymentCardNote)
    })
})

describe('the Spanish welcome title', () => {
    it.each(['es-419', 'es-AR'] as const)(
        '%s shows "Bienvenid@" and gives screen readers a spoken form without the @',
        async (locale) => {
            const g = ((await loadMessages(locale)) as unknown as Record<string, any>).home.gettingStarted
            expect(g.welcomeTitle).toBe('¡Bienvenid@ a Peanut!')
            expect(g.welcomeTitleSpoken).toBe('¡Te damos la bienvenida a Peanut!')
        }
    )
})
