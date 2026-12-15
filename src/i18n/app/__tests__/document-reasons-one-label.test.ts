import { loadMessages } from '../messages'

// One label everywhere: a document the account's rules refuse reads the same whichever reason carries it.
it.each(['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'] as const)(
    'the document-country reason reads like the insufficient-document reason (%s)',
    async (locale) => {
        const { reasons } = (await loadMessages(locale)).identity as { reasons: Record<string, string> }
        expect(reasons.document_country_unsupported).toBe(reasons.identity_document_insufficient)
    }
)
