import { loadMessages } from '../messages'

// One label everywhere: a document the account's rules refuse reads the same whichever reason carries it.
it.each(['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'] as const)(
    'the document-country reason reads like the insufficient-document reason (%s)',
    async (locale) => {
        const { reasons } = (await loadMessages(locale)).identity as { reasons: Record<string, string> }
        expect(reasons.document_country_unsupported).toBe(reasons.identity_document_insufficient)
    }
)

// Every screen says the same thing about the card and a Chinese passport (TASK-26372).
it.each(['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'] as const)(
    'the reason starts with the title of the card screen (%s)',
    async (locale) => {
        const messages = await loadMessages(locale)
        const { reasons } = messages.identity as { reasons: Record<string, string> }
        const { status } = messages.card as unknown as { status: Record<string, string> }
        expect(status.documentClosedTitle).toBeTruthy()
        expect(reasons.document_country_closed.startsWith(status.documentClosedTitle)).toBe(true)
        // plain statement, with no promise about the future
        expect(
            `${status.documentClosedTitle} ${status.documentClosedBody} ${reasons.document_country_closed}`
        ).not.toMatch(/paus|temporar|temporár|right now|for now|\byet\b|por ahora|todavía|momento|ainda|暂|目前|恢复/i)
    }
)
