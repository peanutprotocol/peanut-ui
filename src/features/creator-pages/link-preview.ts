// The link preview of /c/<username>: what a chat app or X shows when someone shares the link.
// Why and how: mono engineering/ui/creator-pages.md, "Link preview".

import type { Locale } from '@/i18n/types'

export type CreatorLinkPreview = {
    /**
     * The language of the preview. Fixed per creator: a crawler sends no language of the person who
     * will read the preview, and each app caches one preview per link.
     */
    locale: Locale
    /** og:title. */
    title: string
    /** og:description. Only claims the creator's pages already make. */
    description: string
    /** The pill over the headline, upper-cased in the image. */
    kicker: string
    /** The headline of the image, one entry per line. At most 3 lines of about 11 characters. */
    headline: string[]
    /** Alt text of the image. */
    imageAlt: string
    /**
     * PNG files in public/creator-pages/<username>/ (the renderer cannot read WebP). `portrait` is
     * a transparent cut-out 422 px wide, cut flush on its right and bottom edges; `name` is the
     * creator's name sticker, 250×105. Both are the page's own approved art, resized.
     */
    portrait: string
    name: string
}

/** One entry per creator with a page, keyed by lowercase username. Without one, /c/ shows the site's card. */
export const CREATOR_LINK_PREVIEWS: Record<string, CreatorLinkPreview> = {
    juanacervio: {
        locale: 'es-ar',
        // "Nita invites you to Peanut"
        title: 'Nita te invita a Peanut',
        // "Get paid from the US and Europe with accounts in USD and EUR. Spend in Argentina with the
        // balance. Peanut is not a bank." (A1's benefit line, E1's accounts claim, the footer line)
        description:
            'Cobrá desde EE. UU. y Europa con cuentas en USD y EUR. Gastá en Argentina con el saldo. Peanut no es un banco.',
        // "Nita's invitation"
        kicker: 'Invitación de Nita',
        // "Get paid from / the US / and Europe."
        headline: ['Cobrá desde', 'EE. UU.', 'y Europa.'],
        // "Black-and-white portrait of Nita (Juana Cervio) next to the text «Nita's invitation. Get paid
        // from the US and Europe.» and the Peanut logo."
        imageAlt:
            'Retrato en blanco y negro de Nita (Juana Cervio) junto al texto «Invitación de Nita. Cobrá desde EE. UU. y Europa.» y el logo de Peanut.',
        portrait: 'og-portrait.png',
        name: 'og-name.png',
    },
}

export function creatorLinkPreview(username: string): CreatorLinkPreview | null {
    // hasOwn: a username such as `constructor` must not resolve to an Object.prototype member.
    return Object.hasOwn(CREATOR_LINK_PREVIEWS, username) ? CREATOR_LINK_PREVIEWS[username] : null
}

/** The path of the preview image. The renderer is src/app/c/[username]/link-preview/route.tsx. */
export function creatorLinkPreviewImagePath(username: string): string {
    return `/c/${encodeURIComponent(username)}/link-preview`
}
