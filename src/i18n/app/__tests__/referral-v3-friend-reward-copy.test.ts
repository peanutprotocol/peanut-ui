/**
 * under referral v3 an inviter earns when an invited friend pays with the peanut card or qr, not on every
 * payment (chip threads 4816044217 and 4816814487 on ui#4489; kush, 6 dec). the copy that says what earns a
 * friend reward says card or qr in every locale, and never "every time".
 */
import en from '@/i18n/app/messages/en.json'
import es419 from '@/i18n/app/messages/es-419.json'
import esAR from '@/i18n/app/messages/es-AR.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'

type Messages = Record<string, unknown>
const at = (messages: Messages, path: string): string | undefined =>
    path.split('.').reduce<unknown>((node, key) => (node as Messages | undefined)?.[key], messages) as
        | string
        | undefined

const KEYS = ['home.carousel.invite.description', 'global.inviteFriendsModal.description', 'rewards.earnWhenFriendsUse']
// es-AR holds only its overrides; the lookup falls back to es-419 for any key it does not override
const LOCALES: [string, Messages, Messages?][] = [
    ['en', en],
    ['es-419', es419],
    ['es-AR', esAR, es419],
    ['pt-BR', ptBR],
]

describe.each(LOCALES)('%s friend reward copy', (_locale, messages, fallback) => {
    it.each(KEYS)('%s names the card or QR and never "every time"', (key) => {
        const text = at(messages, key) ?? (fallback && at(fallback, key))
        expect(text).toBeDefined()
        expect(text).toMatch(/QR/)
        expect(text).toMatch(/Peanut Card/)
        expect(text).not.toMatch(/every time|whenever|cada vez|sempre que|toda vez/i)
    })
})
