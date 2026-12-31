import { loadMessages } from '../messages'

// One label everywhere: a document the account's rules refuse reads the same whichever reason carries it.
it.each(['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'] as const)(
    'the document-country reason reads like the insufficient-document reason (%s)',
    async (locale) => {
        const { reasons } = (await loadMessages(locale)).identity as { reasons: Record<string, string> }
        expect(reasons.document_country_unsupported).toBe(reasons.identity_document_insufficient)
    }
)

// Every screen names the same IDs for a card closed for the ID on file (TASK-26372).
it.each(['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'] as const)(
    'the closed card reads the same on the card screen and in its drawer (%s)',
    async (locale) => {
        const messages = await loadMessages(locale)
        const { reasons } = messages.identity as { reasons: Record<string, string> }
        const { status } = messages.card as unknown as { status: Record<string, string> }
        expect(status.documentClosedBody).toBeTruthy()
        expect(reasons.document_country_closed.toLowerCase()).toContain(status.documentClosedBody.toLowerCase())
        // no nationality or passport, and no promise about the future
        expect(
            `${status.documentClosedTitle} ${status.documentClosedBody} ${reasons.document_country_closed}`
        ).not.toMatch(
            /paus|temporar|temporár|right now|for now|\byet\b|por ahora|todavía|momento|ainda|暂|目前|恢复|chin|中国|passport|pasaporte|passaporte|护照/i
        )
    }
)
