/*
 * The approved link-preview cards (mono projects/social-previews/architecture.md,
 * section 2). The page shows a row once a fixture in
 * src/features/social-preview/fixtures.ts carries the card's id, so the section
 * grows as each card's PR lands and never documents a card that is not built.
 */

export type CardFamily = 'Site default' | 'Headline' | 'Blog' | 'Identity' | 'Money'

export type CatalogRow = {
    id: string
    name: string
    family: CardFamily
    /** CardSpec template id (`t`) */
    template: string
    routes: string
    inputs: string
    ground: string
}

export const CARD_CATALOG: CatalogRow[] = [
    {
        id: 'D-A',
        name: 'Site default',
        family: 'Site default',
        template: 'default',
        routes: 'Root layout, home pages, /lp, /careers, /press, legal pages, /qr/<code>, /q/<placement>, every page without its own card, every unreadable link',
        inputs: 'Page language',
        ground: 'Pink',
    },
    {
        id: 'H1',
        name: 'Country',
        family: 'Headline',
        template: 'headline',
        routes: '/[locale]/[country]',
        inputs: 'Page title, country name, sticker and flag',
        ground: 'Pink',
    },
    {
        id: 'H2',
        name: 'Send money',
        family: 'Headline',
        template: 'headline',
        routes: '/[locale]/send-money-to/*, /[locale]/send-money-from/*/to/*, /[locale]/receive-money-from/*',
        inputs: 'Page title, country name, sticker and flag',
        ground: 'Green',
    },
    {
        id: 'H3',
        name: 'Payment method',
        family: 'Headline',
        template: 'headline',
        routes: '/[locale]/pay-with/*, /[locale]/deposit/*, /[locale]/withdraw/*',
        inputs: 'Page title, method name, method logo',
        ground: 'Yellow',
    },
    {
        id: 'H4',
        name: 'Compare',
        family: 'Headline',
        template: 'compare',
        routes: '/[locale]/compare/*',
        inputs: 'Competitor name, page title',
        ground: 'Cream',
    },
    {
        id: 'H5',
        name: 'Feature page',
        family: 'Headline',
        template: 'headline',
        routes: 'Star landing pages, /tools/*',
        inputs: 'Chip, lead, Knerd kicker, line, hero art',
        ground: 'Pink',
    },
    {
        id: 'H6',
        name: 'Guide with a number',
        family: 'Headline',
        template: 'number',
        routes: '/[locale]/use-cases/*',
        inputs: 'The number, page title, flag',
        ground: 'Pink',
    },
    {
        id: 'H7',
        name: 'Story',
        family: 'Headline',
        template: 'story',
        routes: '/[locale]/stories/*',
        inputs: 'Person name, page title, photo',
        ground: 'Yellow',
    },
    {
        id: 'H8',
        name: 'Help article',
        family: 'Headline',
        template: 'help',
        routes: '/[locale]/help/*',
        inputs: 'Article title',
        ground: 'Cream',
    },
    {
        id: 'H9',
        name: 'Hub or list',
        family: 'Headline',
        template: 'headline',
        routes: '/[locale]/content, /[locale]/content/*, /[locale]/help, /[locale]/stories',
        inputs: 'Fixed hub copy',
        ground: 'Sky',
    },
    {
        id: 'H10',
        name: 'No art, long title',
        family: 'Headline',
        template: 'plain',
        routes: '/[locale]/status, and any page whose kicker does not fit',
        inputs: 'Page title',
        ground: 'Pink',
    },
    {
        id: 'B-A',
        name: 'Blog post',
        family: 'Blog',
        template: 'blog',
        routes: '/[locale]/blog/*',
        inputs: 'og_kicker or first tag, title, date, author',
        ground: 'Per first tag',
    },
    {
        id: 'P',
        name: 'Profile',
        family: 'Identity',
        template: 'profile',
        routes: '/<username>, /send/<username>, /request/<username>',
        inputs: 'Username',
        ground: 'Pink',
    },
    {
        id: 'I1',
        name: 'Invite',
        family: 'Identity',
        template: 'invite',
        routes: '/invite?code=<username>, /c/<name> without card art',
        inputs: 'Inviter name',
        ground: 'Pink',
    },
    {
        id: 'I2',
        name: 'Creator',
        family: 'Identity',
        template: 'creator',
        routes: '/c/<name> with card art',
        inputs: 'Creator art, line, call to action',
        ground: 'Creator art, pink panel',
    },
    {
        id: 'I3',
        name: 'Merchant',
        family: 'Identity',
        template: 'merchant',
        routes: '/m/<slug>',
        inputs: 'Merchant name, photo, logo',
        ground: 'Pink',
    },
    {
        id: 'I4',
        name: 'Badge',
        family: 'Identity',
        template: 'badge',
        routes: '/invite?code=<username>&badge=<code>',
        inputs: 'Inviter name, badge art and name',
        ground: 'Yellow',
    },
    {
        id: 'I5',
        name: 'App',
        family: 'Identity',
        template: 'app',
        routes: '/app',
        inputs: 'None (English only)',
        ground: 'Sky',
    },
    {
        id: 'M1',
        name: 'Request',
        family: 'Money',
        template: 'request',
        routes: '/<username>/<amount>, /pay/<username>/<amount>, ?id=, unpaid ?chargeId=',
        inputs: 'Requester, asked amount, note',
        ground: 'Pink',
    },
    {
        id: 'M2',
        name: 'Pot',
        family: 'Money',
        template: 'pot',
        routes: 'Request links that have received money',
        inputs: 'Requester, received, goal, number of payers',
        ground: 'Pink',
    },
    {
        id: 'M3',
        name: 'Claim',
        family: 'Money',
        template: 'claim',
        routes: '/claim (open link)',
        inputs: 'Sender, amount',
        ground: 'Yellow',
    },
    {
        id: 'M4',
        name: 'Closed',
        family: 'Money',
        template: 'closed',
        routes: 'Claimed or cancelled claim links, closed requests',
        inputs: 'Title, sender or requester, date',
        ground: 'Cream',
    },
    {
        id: 'T2',
        name: 'Receipt',
        family: 'Money',
        template: 'receipt',
        routes: '/receipt/<entryId> (done), paid ?chargeId=',
        inputs: 'From, to, date, amount',
        ground: 'Pink',
    },
]

export const CARD_RULES = [
    'Art comes only from committed image files. Cards lay out type, layout boxes (fills, borders, hard shadows, radius) and those files; nothing is drawn in code.',
    'One Knerd main line per card. Names, notes and sentences are Montserrat.',
    'Avatars are left out where they compete with the Knerd main line.',
    'Dates show the day only, never a time: the backend has no time zone for the reader.',
    'Amounts read "USD 25": the ISO code, a space, the number, decimals only when the amount is not whole.',
    'The card language is the language of the person who made the link, never the viewer’s. Pages use the language of their content.',
    'Card specs are sealed in the image address, so /api/og draws only cards the server wrote.',
    'Marketing never addresses UK residents.',
]

/**
 * The rows whose card has its own fixture: id `H1`, or `D-A.en`, `P.es-AR`
 * for a card id with a suffix. A shared template is not enough: H2 uses the
 * same template as H1 but is built only when its own fixture lands.
 */
export const builtRows = (fixtureIds: readonly string[]): CatalogRow[] =>
    CARD_CATALOG.filter(({ id }) => fixtureIds.some((fixtureId) => fixtureId === id || fixtureId.startsWith(`${id}.`)))
