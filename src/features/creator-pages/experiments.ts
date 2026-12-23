// How to change the split, add a creator and read the result: mono engineering/ui/creator-pages.md
// Plain data per creator, no components: the route reads the title and the experiment from here, and the components live in page-components.ts.

import type { CreatorArt } from '@/features/social-preview/types'
import type { FullSiteLocale } from '@/i18n/types'

export type CreatorPageExperiment = {
    /** Must pass `isCreatorPageLabel` (`^[a-z0-9][a-z0-9-]{0,31}$`). Recorded as `experiment_id`. Change it whenever the variants or weights below change: a new id re-randomises visitors and separates the results. */
    id: string
    /**
     * The browser-tab title, which an in-app browser shows in its top bar. One per creator, the same
     * for every variant, so the arms do not differ before the page is seen. It is copy, not part of
     * the test: changing it needs no new experiment id. One per creator page language.
     */
    title: Record<FullSiteLocale, string>
    variants: {
        /** Same rule. Recorded as `variant`. Its component is in page-components.ts. */
        id: string
        /** Share of new visitors, relative to the other weights. 0 parks the variant. */
        weight: number
    }[]
    /**
     * The creator's own link-preview card (I2, src/features/social-preview/kinds/creator.ts): art the
     * card draws and its lines, one per creator page language. Without it the link shows the invite card.
     */
    card?: {
        art: CreatorArt
        line: Record<FullSiteLocale, string>
        cta: Record<FullSiteLocale, string>
    }
}

/** One entry per creator, keyed by lowercase username. A creator without an entry is sent to /invite?code=<username>. */
export const CREATOR_PAGE_EXPERIMENTS: Record<string, CreatorPageExperiment> = {
    juanacervio: {
        id: 'nita-2026-11-a',
        title: {
            'es-ar': 'Invitación de Nita',
            'es-419': 'Invitación de Nita',
            en: 'Nita’s invite',
            'pt-br': 'Convite da Nita',
        },
        variants: [
            { id: 'a1', weight: 1 },
            { id: 'g2', weight: 1 },
            { id: 'e1', weight: 1 },
        ],
        card: {
            art: { paper: 'e1-paper', wordmark: 'e1-nita-wordmark', cutout: 'e1-nita-cutout' },
            line: {
                'es-ar': 'Yo cobro del exterior con Peanut.',
                'es-419': 'Cobro del exterior con Peanut.',
                en: 'I get paid from abroad with Peanut.',
                'pt-br': 'Eu recebo do exterior com o Peanut.',
            },
            cta: {
                'es-ar': 'Sumate con Nita',
                'es-419': 'Únete con Nita',
                en: 'Join with Nita',
                'pt-br': 'Entre com a Nita',
            },
        },
    },
    // Not a creator: `squirrel` is the inviter behind the Palermo poster QR codes (TASK-24170).
    // peanut.me/go/palermo/<n> lands here. One page, no test.
    squirrel: {
        id: 'palermo-2026-12-a',
        title: {
            'es-ar': 'Peanut no es un banco',
            'es-419': 'Peanut no es un banco',
            en: 'Peanut is not a bank',
            'pt-br': 'O Peanut não é um banco',
        },
        variants: [{ id: 'bank', weight: 1 }],
    },
}

export function creatorPageExperiment(username: string): CreatorPageExperiment | null {
    // hasOwn: a username such as `constructor` must not resolve to an Object.prototype member.
    return Object.hasOwn(CREATOR_PAGE_EXPERIMENTS, username) ? CREATOR_PAGE_EXPERIMENTS[username] : null
}
