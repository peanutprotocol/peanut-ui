// The partners screen (Profile → Who handles the money) for a resident of Argentina, Brazil and
// Germany, each with the local account, USD and EUR on, and the card. Every person here is invented.

import type { Fixture } from './types'
import { responses, type State } from './verification'

const ALL_ON = {
    local: { state: 'on' },
    bank: { USD: { state: 'on' }, EUR: { state: 'on' } },
    card: { state: 'on' },
} as const

const partners = (about: string, residence: State['residence']): Fixture => ({
    route: '/profile/partners',
    about,
    responses: responses({ residence, ...ALL_ON }),
})

export const PARTNERS_FIXTURES: Record<string, Fixture> = {
    'partners-ar': partners('Argentina: Manteca leads, then Bridge, the card and Pix withdrawals.', 'AR'),
    'partners-br': partners('Brazil: Avenia leads, then Bridge and the card.', 'BR'),
    'partners-eea': partners('Germany: Bridge Europe leads, then the card, QR in Argentina and Pix.', 'DE'),
}
