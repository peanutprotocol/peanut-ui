'use client'

import { useTranslations } from 'next-intl'

const LINK_CLASSES = 'underline underline-offset-2'

/**
 * Bridge's acceptance sentence for terms of service reliance (TASK-25694): Bridge's exact words, each
 * document its own link to the entity that serves the user's residence (`bridgeTermsToAccept`). A link
 * opens the document and nothing else (design.md, consent screens); the "Accept" button records consent.
 */
export function BridgeTermsSentence({ documents }: { documents: { terms: string; privacy: string } }) {
    const t = useTranslations('kyc.bridgeTerms')
    return (
        <>
            {t.rich('sentence', {
                terms: (chunks) => (
                    <a href={documents.terms} target="_blank" rel="noopener noreferrer" className={LINK_CLASSES}>
                        {chunks}
                    </a>
                ),
                privacy: (chunks) => (
                    <a href={documents.privacy} target="_blank" rel="noopener noreferrer" className={LINK_CLASSES}>
                        {chunks}
                    </a>
                ),
            })}
        </>
    )
}
