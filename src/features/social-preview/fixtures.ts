import type { Money, Person, PreviewSubject, SubjectOf } from './types'

/*
 * Every card the gallery (/dev/social-previews), the render diff and the tests
 * draw. Ids that match a mock reference image (mono projects/social-previews/
 * qa/reference/<id>.png) are the mock-parity set. Each card PR adds its kind's
 * fixtures here.
 */

export type PreviewFixture = { id: string; subject: PreviewSubject }

/** Inputs every card that prints people or money is tested with. */
export const EDGE = {
    longName: { name: 'maximilianoalejandro' } satisfies Person,
    longEns: { name: 'maximilianoalejandro.eth' } satisfies Person,
    peanutName: { name: 'konrad.peanut.me' } satisfies Person,
    address: { address: '0x1234567890abcdef1234567890abcdef1234abcd' } satisfies Person,
    fiveDigitAmount: { amount: '12345.67', currency: 'USD' } satisfies Money,
    emojiNote: 'Asado del sábado 🥩🔥 con los pibes',
    cjkNote: '晚饭 dinner 🍜',
    longNote: 'Gracias por el asado del sábado, la próxima invito yo sin falta',
} as const

// the mock's send link: oscar sent USD 50 on 8 Dec 2026
const OSCAR: Person = { name: 'oscar' }
const claim = (
    status: 'open' | 'claimed' | 'cancelled',
    sender: Person,
    initiatorLocale?: string
): SubjectOf<'claim'> => ({
    kind: 'claim',
    status,
    sender,
    amount: { amount: '50', currency: 'USD' },
    sentOn: '2026-12-08T14:05:00.000Z',
    initiatorLocale,
})

// the mock's receipt: maria paid konrad USD 25 on 8 Dec 2026
const receipt = (initiatorLocale?: string, overrides: Partial<SubjectOf<'receipt'>> = {}): SubjectOf<'receipt'> => ({
    kind: 'receipt',
    verb: 'send',
    status: 'done',
    from: { name: 'maria' },
    to: { name: 'konrad' },
    amount: { amount: '25', currency: 'USD' },
    date: '2026-12-08T14:05:00.000Z',
    initiatorLocale,
    ...overrides,
})

// the mock's request: konrad asks USD 25 for Saturday's asado; the pot has USD 84 of USD 120 from 7 people
const KONRAD: Person = { name: 'konrad' }
const request = (initiatorLocale?: string, overrides: Partial<SubjectOf<'request'>> = {}): SubjectOf<'request'> => ({
    kind: 'request',
    status: 'open',
    requester: KONRAD,
    asked: { amount: '25', currency: 'USD' },
    note: 'Asado del sábado',
    initiatorLocale,
    ...overrides,
})
const pot = (initiatorLocale?: string, overrides: Partial<SubjectOf<'request'>> = {}): SubjectOf<'request'> =>
    request(initiatorLocale, {
        asked: { amount: '120', currency: 'USD' },
        received: { amount: '84', currency: 'USD' },
        payers: 7,
        ...overrides,
    })

export const FIXTURES: PreviewFixture[] = [
    // D-A in its four languages (mock parity)
    { id: 'D-A.en', subject: { kind: 'default', locale: 'en' } },
    { id: 'D-A.es-419', subject: { kind: 'default', locale: 'es-419' } },
    { id: 'D-A.es-AR', subject: { kind: 'default', locale: 'es-AR' } },
    { id: 'D-A.pt-BR', subject: { kind: 'default', locale: 'pt-BR' } },
    // a helper page that passes its own title and description
    {
        id: 'default.page-title',
        subject: {
            kind: 'default',
            locale: 'pt-BR',
            title: 'Carreiras no Peanut: vagas abertas para engenharia, design e crescimento',
            description: 'Trabalhe com a gente.',
        },
    },
    { id: 'default.unreadable', subject: { kind: 'unreadable' } },
    // P, the profile card, in the owner's language (no mock: it keeps its pre-sweep look)
    { id: 'P.en', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'en' } },
    { id: 'P.es-419', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'es-MX' } },
    { id: 'P.es-AR', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'es-AR' } },
    { id: 'P.pt-BR', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'pt-BR' } },
    // an API without initiatorLocale yet, and a language with no cards: English
    { id: 'P.no-locale', subject: { kind: 'profile', person: { name: 'kkonrad' } } },
    { id: 'P.unknown-locale', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'fr-FR' } },
    // the widest 12-character handle the signup rule allows
    { id: 'P.long-name', subject: { kind: 'profile', person: { name: 'mmmmmmmmmmmm' }, initiatorLocale: 'pt-BR' } },
    { id: 'P.short-name', subject: { kind: 'profile', person: { name: 'hugo' }, initiatorLocale: 'es-AR' } },

    // M3, an open send link, in the sender's language (mock parity: es-AR)
    { id: 'M3', subject: claim('open', OSCAR, 'es-AR') },
    { id: 'M3.en', subject: claim('open', OSCAR, 'en') },
    { id: 'M3.es-419', subject: claim('open', OSCAR, 'es-CO') },
    { id: 'M3.pt-BR', subject: claim('open', OSCAR, 'pt-BR') },
    // an API without initiatorLocale yet: English
    { id: 'M3.no-locale', subject: claim('open', OSCAR) },
    { id: 'M3.five-digit', subject: { ...claim('open', OSCAR, 'es-AR'), amount: EDGE.fiveDigitAmount } },
    { id: 'M3.long-name', subject: { ...claim('open', EDGE.longName, 'pt-BR'), amount: EDGE.fiveDigitAmount } },
    { id: 'M3.address', subject: claim('open', EDGE.address, 'en') },
    // a token that is no USD stablecoin: the site default in the sender's language
    { id: 'M3.other-token', subject: { ...claim('open', OSCAR, 'es-AR'), amount: undefined } },
    // M4, the link was collected (mock parity: es-AR), and the other closed states
    { id: 'M4', subject: claim('claimed', OSCAR, 'es-AR') },
    { id: 'M4.en', subject: claim('claimed', OSCAR, 'en') },
    { id: 'M4.es-419', subject: claim('claimed', OSCAR, 'es') },
    { id: 'M4.pt-BR', subject: claim('claimed', EDGE.longName, 'pt-BR') },
    // an API without createdAt yet: no date
    { id: 'M4.no-date', subject: { ...claim('claimed', EDGE.address), sentOn: undefined } },
    { id: 'M4.cancelled', subject: claim('cancelled', OSCAR, 'en') },
    { id: 'M4.cancelled.pt-BR', subject: claim('cancelled', OSCAR, 'pt-BR') },

    // T2, a done payment, in the payer's language (mock parity: es-AR, on pink, date only)
    { id: 'T2', subject: receipt('es-AR') },
    { id: 'T2.en', subject: receipt('en') },
    { id: 'T2.es-419', subject: receipt('es-MX') },
    { id: 'T2.pt-BR', subject: receipt('pt-BR') },
    // an API without initiatorLocale yet: English
    { id: 'T2.no-locale', subject: receipt() },
    { id: 'T2.five-digit', subject: receipt('es-AR', { amount: EDGE.fiveDigitAmount }) },
    {
        id: 'T2.long-names',
        subject: receipt('es-419', { from: EDGE.longName, to: EDGE.longEns, amount: EDGE.fiveDigitAmount }),
    },
    { id: 'T2.address', subject: receipt('en', { from: EDGE.address, to: EDGE.peanutName }) },
    { id: 'T2.request-payment', subject: receipt('en', { verb: 'request_payment' }) },
    // a Pix QR payment leads with the reais the merchant got, as the receipt page does
    {
        id: 'T2.qr-brl',
        subject: receipt('pt-BR', {
            verb: 'qr_payment',
            to: { name: 'Padaria Pão Quente' },
            amount: { amount: '503.5', currency: 'BRL' },
        }),
    },
    // not a done payment between two people: the site default in the payer's language
    { id: 'T2.pending', subject: receipt('es-AR', { status: 'pending' }) },
    { id: 'T2.withdrawal', subject: receipt('en', { verb: 'other' }) },

    // M1, a request with nothing paid yet, in the requester's language (mock parity: es-AR)
    { id: 'M1', subject: request('es-AR') },
    { id: 'M1.en', subject: request('en') },
    { id: 'M1.es-419', subject: request('es-MX') },
    { id: 'M1.pt-BR', subject: request('pt-BR', { note: 'Churrasco de sábado' }) },
    // an API without initiatorLocale yet, and a typed link with no note: English
    { id: 'M1.no-locale', subject: request(undefined, { note: undefined }) },
    { id: 'M1.five-digit', subject: request('es-AR', { asked: EDGE.fiveDigitAmount }) },
    { id: 'M1.long-name', subject: request('pt-BR', { requester: EDGE.longName, asked: EDGE.fiveDigitAmount }) },
    { id: 'M1.address', subject: request('en', { requester: EDGE.address, note: EDGE.emojiNote }) },
    { id: 'M1.long-note', subject: request('es-419', { requester: EDGE.longEns, note: EDGE.longNote }) },
    // a request asked in another currency shows that currency
    { id: 'M1.ars', subject: request('es-AR', { asked: { amount: '25000', currency: 'ARS' }, note: EDGE.cjkNote }) },
    // M2, a request someone paid into (mock parity: es-AR)
    { id: 'M2', subject: pot('es-AR') },
    { id: 'M2.en', subject: pot('en') },
    { id: 'M2.es-419', subject: pot('es-CO') },
    { id: 'M2.pt-BR', subject: pot('pt-BR') },
    { id: 'M2.no-locale', subject: pot() },
    // one payer reads in the singular; a request paid in full shows a full bar, never a receipt
    { id: 'M2.one-payer', subject: pot('en', { received: { amount: '30', currency: 'USD' }, payers: 1 }) },
    { id: 'M2.full', subject: pot('pt-BR', { received: { amount: '120', currency: 'USD' } }) },
    // the API closes a request once it is paid off: still M2 at 100 %, not the closed card
    { id: 'M2.paid-off', subject: pot('en', { status: 'closed', received: { amount: '120', currency: 'USD' } }) },
    {
        id: 'M2.five-digit',
        subject: pot('es-AR', {
            requester: EDGE.longName,
            asked: { amount: '20000', currency: 'USD' },
            received: EDGE.fiveDigitAmount,
            payers: 23,
        }),
    },
    // no amount asked: no goal line, no bar, no coin
    { id: 'M2.no-goal', subject: pot('es-AR', { asked: undefined, requester: EDGE.address }) },
    // a closed request: who asked, never the amount
    { id: 'M4.request-closed', subject: pot('es-AR', { status: 'closed' }) },
    { id: 'M4.request-closed.en', subject: pot('en', { status: 'closed' }) },
    { id: 'M4.request-closed.pt-BR', subject: request('pt-BR', { status: 'closed' }) },
    // an open request with no amount and nothing paid: the requester's profile card
    { id: 'P.request-open-amount', subject: request('es-AR', { asked: undefined }) },
]
