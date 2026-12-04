// The partners screen (Profile → Who handles the money) for a resident of Argentina, Brazil and
// Germany, each with the local account, USD and EUR on, and the card. Every person and account number
// here is invented; the bank names and addresses are the ones in Bridge's public API docs.

import type { DepositAccount } from '@/features/deposit-accounts/types'
import type { Fixture } from './types'
import { eurAccount, responses, usdAccount, type State } from './verification'

const ALL_ON = {
    local: { state: 'on' },
    bank: { USD: { state: 'on' }, EUR: { state: 'on' } },
    card: { state: 'on' },
} as const

const HELD: DepositAccount[] = [
    {
        ...usdAccount,
        instructions: {
            ...usdAccount.instructions,
            bankName: 'Lead Bank',
            bankAddress: '1801 Main St., Kansas City, MO 64108',
        },
    },
    {
        ...eurAccount,
        instructions: {
            ...eurAccount.instructions,
            bankName: 'Banking Circle S.A.',
            bankAddress: '2 Boulevard de la Foire, L-1528 Luxembourg',
        },
    },
]

const partners = (about: string, residence: State['residence']): Fixture => ({
    route: '/profile/partners',
    about,
    responses: responses({ residence, ...ALL_ON, held: HELD }),
})

export const PARTNERS_FIXTURES: Record<string, Fixture> = {
    'partners-ar': partners('Argentina: Manteca leads, then Bridge, the card and Pix withdrawals.', 'AR'),
    'partners-br': partners('Brazil: Avenia leads, then Bridge and the card.', 'BR'),
    'partners-eea': partners(
        'Germany: Bridge Europe leads (its sheet lists the USD and EUR banks), then the card.',
        'DE'
    ),
}
