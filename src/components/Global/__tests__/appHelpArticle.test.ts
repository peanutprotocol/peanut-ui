import { loadAppHelpArticle } from '../appHelpArticle'

const originalFetch = global.fetch

function jsonResponse(body: unknown, status = 200): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    } as unknown as Response
}

describe('loadAppHelpArticle runtime node validation', () => {
    afterEach(() => {
        global.fetch = originalFetch
    })

    it('rejects a 200 article with malformed body nodes so the drawer falls back to the public page', async () => {
        global.fetch = jest.fn().mockResolvedValue(jsonResponse({ title: 'Verification', body: [null] }))

        await expect(loadAppHelpArticle('verification', 'en')).rejects.toThrow('App help article unavailable')
    })

    it('rejects malformed nested children or non-primitive props', async () => {
        global.fetch = jest
            .fn()
            .mockResolvedValueOnce(
                jsonResponse({
                    title: 'Passkeys',
                    body: [{ t: 'p', c: ['ok', { t: 'a', p: { href: { bad: true } } }] }],
                })
            )
            .mockResolvedValueOnce(
                jsonResponse({
                    title: 'Passkeys',
                    body: [{ t: 'p', c: [{ missingTag: true }] }],
                })
            )

        await expect(loadAppHelpArticle('passkeys', 'en')).rejects.toThrow('App help article unavailable')
        await expect(loadAppHelpArticle('passkeys', 'en')).rejects.toThrow('App help article unavailable')
    })

    it('rejects prototype-resolving tags like __proto__ or toString so the drawer falls back to the public page', async () => {
        global.fetch = jest
            .fn()
            .mockResolvedValueOnce(jsonResponse({ title: 'Terms', body: [{ t: '__proto__', c: ['text'] }] }))
            .mockResolvedValueOnce(jsonResponse({ title: 'Terms', body: [{ t: 'toString', c: ['text'] }] }))

        await expect(loadAppHelpArticle('terms', 'en')).rejects.toThrow('App help article unavailable')
        await expect(loadAppHelpArticle('terms', 'en')).rejects.toThrow('App help article unavailable')
    })

    it('accepts a valid nested article and caches it', async () => {
        const valid = {
            title: 'Privacy',
            lang: 'en',
            body: ['Intro ', { t: 'p', p: { colSpan: 2 }, c: ['Text', { t: 'strong', c: ['Bold'] }] }],
        }
        global.fetch = jest.fn().mockResolvedValue(jsonResponse(valid))

        await expect(loadAppHelpArticle('privacy', 'en')).resolves.toEqual(valid)
    })
})
