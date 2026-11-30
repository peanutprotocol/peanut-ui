/**
 * iOS never ties points to invites or to friends paying (Konrad, 26 Nov 2026,
 * TASK-25403). Points come from the user's own activity; an iOS string may say
 * "points" or may talk about inviting friends, never both.
 */
import type { AppLocale } from '../config'
import { loadMessages } from '../messages'

const LOCALES: AppLocale[] = ['en', 'es-419', 'es-AR', 'pt-BR']
const POINTS = /\b(points?|puntos?|pontos?)\b/i
const INVITES_OR_FRIENDS = /(invit|friend|amig|convid|referr|referid|indica)/i

/** every leaf under any iosCopy block, with its path */
const iosLeaves = (node: unknown, path = '', underIos = false): Array<[string, string]> => {
    if (typeof node === 'string') return underIos ? [[path, node]] : []
    if (!node || typeof node !== 'object') return []
    return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
        iosLeaves(value, path ? `${path}.${key}` : key, underIos || key === 'iosCopy')
    )
}

describe('iOS copy ties no points to invites or friends', () => {
    it.each(LOCALES)('%s', async (locale) => {
        const leaves = iosLeaves(await loadMessages(locale))
        expect(leaves.length).toBeGreaterThan(0)

        const offenders = leaves.filter(([, text]) => POINTS.test(text) && INVITES_OR_FRIENDS.test(text))
        expect(offenders).toEqual([])
    })

    it.each(LOCALES)(
        '%s still says points, never dollars, where the carousel invite card spoke of earning',
        async (locale) => {
            const messages = (await loadMessages(locale)) as unknown as {
                home: { carousel: { iosCopy: { invite: { description: string } } } }
            }
            const description = messages.home.carousel.iosCopy.invite.description
            expect(description).toMatch(POINTS)
            expect(description).not.toMatch(/\$/)
        }
    )
})
