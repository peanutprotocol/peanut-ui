import { computeWrappedFacts, historyCoversYear, type WrappedProfile } from '../facts'
import type { HistoryEntry } from '@/utils/history.utils'

const ME = 'user-me'
let seq = 0

type Overrides = Omit<Partial<HistoryEntry>, 'extraData'> & { extraData?: HistoryEntry['extraData'] }

function row(kind: string, overrides: Overrides = {}): HistoryEntry {
    seq++
    return {
        uuid: `row-${seq}`,
        type: 'TRANSACTION_INTENT',
        timestamp: new Date('2026-03-10T12:00:00Z'),
        amount: '10',
        chainId: '42161',
        tokenSymbol: 'USDC',
        tokenAddress: '0x0',
        status: 'COMPLETED',
        userRole: 'SENDER',
        // the viewer's side comes from userRole; both defaults are outside parties
        senderAccount: { identifier: 'outside', type: 'bank', isUser: false },
        recipientAccount: { identifier: 'merchant', type: 'merchant', isUser: false },
        ...overrides,
        extraData: { kind, ...overrides.extraData },
    }
}

const user = (id: string, username = id) => ({
    identifier: id,
    type: 'peanut-wallet',
    isUser: true,
    userId: id,
    username,
})

const profile = (overrides: Partial<WrappedProfile> = {}, createdAt = '2025-05-01T00:00:00Z'): WrappedProfile => ({
    invitedBy: null,
    invitesSent: [],
    ...overrides,
    user: { userId: ME, createdAt, badges: [], ...overrides.user },
})

describe('computeWrappedFacts', () => {
    it('returns honest zeros for an empty year', () => {
        expect(computeWrappedFacts([], profile())).toEqual({
            total: 0,
            months: Array(12).fill(0),
            activeDays: 0,
            purchaseDays: 0,
            countries: [],
            cards: 0,
            qr: 0,
            bankIn: 0,
            bankOut: 0,
            cryptoIn: 0,
            peers: 0,
            mutual: false,
            joins: 0,
            invited: false,
            badges: 0,
            joinedThisYear: false,
        })
    })

    it('counts only rows inside UTC 2026', () => {
        const facts = computeWrappedFacts(
            [
                row('QR_PAY', { timestamp: new Date('2025-12-31T23:59:59Z') }),
                row('QR_PAY', { timestamp: new Date('2026-01-01T00:00:00Z') }),
                row('QR_PAY', { timestamp: new Date('2026-12-31T23:59:59Z') }),
                row('QR_PAY', { timestamp: new Date('2027-01-01T00:00:00Z') }),
            ],
            profile()
        )
        expect(facts.total).toBe(2)
        expect(facts.months[0]).toBe(1)
        expect(facts.months[11]).toBe(1)
        expect(facts.activeDays).toBe(2)
    })

    it.each([
        ['failed', { status: 'FAILED' }],
        ['pending', { status: 'PENDING' }],
        ['refunded', { status: 'REFUNDED' }],
        ['cancelled', { cancelledAt: new Date('2026-03-11T00:00:00Z') }],
        ['a card refund', { extraData: { isRefund: true } }],
        ['a negative amount', { amount: '-4' }],
        ['a refund on its way back', { extraData: { refundInFlight: true } }],
        ['a returned Pix deposit', { extraData: { pixReturned: true as const } }],
        ['a viewer of someone else', { userRole: 'NONE' as const }],
    ])('skips %s', (_label, overrides) => {
        expect(computeWrappedFacts([row('CARD_SPEND_CLEAR', overrides as Overrides)], profile()).total).toBe(0)
    })

    it('skips card funding, rewards, reversals, chargebacks and request pots', () => {
        const rows = [
            row('INTERNAL_TRANSFER'),
            row('REWARD_PAYOUT', { userRole: 'RECIPIENT' }),
            row('PERK_REWARD', { userRole: 'RECIPIENT' }),
            row('CARD_AUTH_REVERSAL'),
            row('CHARGEBACK'),
            row('REFUND', { userRole: 'RECIPIENT' }),
            row('P2P_REQUEST_FULFILL', { isRequestLink: true, extraData: { isRequestPotRollup: true } }),
        ]
        expect(computeWrappedFacts(rows, profile()).total).toBe(0)
    })

    it('skips the onboarding test transaction and money between own accounts', () => {
        const rows = [
            row('DIRECT_TRANSFER', {
                userRole: 'RECIPIENT',
                senderAccount: { ...user('peanut'), username: 'Enjoy Peanut!' },
            }),
            row('SEND_LINK', { status: 'CLAIMED', recipientAccount: user(ME) }),
            row('CRYPTO_DEPOSIT', { userRole: 'RECIPIENT', senderAccount: user(ME) }),
        ]
        expect(computeWrappedFacts(rows, profile()).total).toBe(0)
    })

    it('dedupes repeated pages and both legs of one card spend', () => {
        const auth = row('CARD_SPEND_AUTH', { extraData: { rainTransactionId: 'rain-1', merchantCountry: 'USA' } })
        const clear = row('CARD_SPEND_CLEAR', { extraData: { parentRainTxId: 'rain-1', merchantCountry: 'USA' } })
        const facts = computeWrappedFacts([auth, auth, clear], profile())
        expect(facts.cards).toBe(1)
        expect(facts.total).toBe(1)
        expect(facts.countries).toEqual(['US'])
    })

    it('derives countries from purchases only and normalizes them to alpha-2', () => {
        const facts = computeWrappedFacts(
            [
                row('CARD_SPEND_CLEAR', { extraData: { merchantCountry: 'de' } }),
                row('CARD_SPEND_CLEAR', { extraData: { merchantCountry: 'Narnia' } }),
                row('QR_PAY', { currency: { amount: '1000', code: 'ARS' } }),
                row('QR_PAY', { currency: { amount: '50', code: 'BRL' }, extraData: { paymentMethod: 'PIX' } }),
                row('QR_PAY', { currency: { amount: '5', code: 'EUR' } }),
                // a Pix key paid to a named person is a send, not a purchase
                row('QR_PAY', {
                    currency: { amount: '5', code: 'MXN' },
                    recipientAccount: { identifier: '123', type: 'pix', isUser: false, fullName: 'Ana' },
                }),
                row('OFFRAMP', { currency: { amount: '5', code: 'COP' } }),
            ],
            profile()
        )
        expect(facts.countries).toEqual(['AR', 'BR', 'DE'])
        expect(facts.cards).toBe(2)
        expect(facts.qr).toBe(3)
        expect(facts.bankOut).toBe(1)
        expect(facts.total).toBe(7)
    })

    it('counts purchase days apart from active days, in UTC', () => {
        const facts = computeWrappedFacts(
            [
                row('CARD_SPEND_CLEAR', { timestamp: new Date('2026-05-01T23:30:00Z') }),
                row('QR_PAY', { timestamp: new Date('2026-05-01T01:00:00Z') }),
                row('ONRAMP', { userRole: 'RECIPIENT', timestamp: new Date('2026-05-02T00:10:00Z') }),
            ],
            profile()
        )
        expect(facts.activeDays).toBe(2)
        expect(facts.purchaseDays).toBe(1)
        expect(facts.months[4]).toBe(3)
    })

    it('counts bank and crypto money in by direction', () => {
        const facts = computeWrappedFacts(
            [
                row('ONRAMP', { userRole: 'RECIPIENT' }),
                // the user's own bank account on the other side is still a deposit
                row('ONRAMP', { userRole: 'RECIPIENT', senderAccount: user(ME) }),
                row('ONRAMP', { userRole: 'RECIPIENT', extraData: { depositKind: 'verification' } }),
                row('CRYPTO_DEPOSIT', {
                    userRole: 'RECIPIENT',
                    senderAccount: { identifier: '0xabc', type: 'evm', isUser: false },
                }),
                row('CRYPTO_WITHDRAW', { userRole: 'RECIPIENT', senderAccount: user('friend') }),
                row('CRYPTO_WITHDRAW'),
            ],
            profile()
        )
        expect(facts.bankIn).toBe(2)
        expect(facts.cryptoIn).toBe(2)
        expect(facts.total).toBe(5)
    })

    it('counts distinct Peanut peers and finds a mutual one', () => {
        const rows = [
            row('DIRECT_TRANSFER', { recipientAccount: user('ana') }),
            row('DIRECT_TRANSFER', { recipientAccount: user('ana') }),
            row('DIRECT_TRANSFER', { recipientAccount: user('bo') }),
            row('SEND_LINK', { status: 'CLAIMED', recipientAccount: { identifier: 'x', type: 'bank', isUser: false } }),
        ]
        const oneWay = computeWrappedFacts(rows, profile())
        expect(oneWay.peers).toBe(2)
        expect(oneWay.mutual).toBe(false)
        expect(oneWay.total).toBe(4)

        const back = row('P2P_REQUEST_FULFILL', { userRole: 'RECIPIENT', senderAccount: user('bo') })
        const both = computeWrappedFacts([...rows, back], profile())
        expect(both.peers).toBe(2)
        expect(both.mutual).toBe(true)
    })

    it('reads invites and badges from the profile', () => {
        const badges = [
            {
                code: 'BETA_TESTER',
                name: 'Beta',
                description: null,
                iconUrl: null,
                color: null,
                earnedAt: '2026-01-02',
            },
            {
                code: 'CARD_PIONEER',
                name: 'Card',
                description: null,
                iconUrl: null,
                color: null,
                earnedAt: '2026-02-02',
            },
            {
                code: 'HIDDEN',
                name: 'H',
                description: null,
                iconUrl: null,
                color: null,
                earnedAt: '2026-02-02',
                isVisible: false,
            },
        ]
        const invitesSent = [
            { inviteeId: 'a', inviteeUsername: 'ana' },
            { inviteeId: 'b', inviteeUsername: '' },
        ]
        const newcomer = computeWrappedFacts(
            [],
            profile(
                { invitedBy: 'kush', invitesSent, user: { badges } as WrappedProfile['user'] },
                '2026-02-01T00:00:00Z'
            )
        )
        expect(newcomer).toMatchObject({ invited: true, joins: 1, badges: 1, joinedThisYear: true })

        // an older account's invitees carry no join date, so the 2026 count stays unknown
        const veteran = computeWrappedFacts([], profile({ invitesSent }))
        expect(veteran).toMatchObject({ invited: false, joins: 0, joinedThisYear: false })
    })
})

describe('historyCoversYear', () => {
    const page = (entries: HistoryEntry[], hasMore = true) => ({ entries, hasMore })

    it('needs at least one page', () => {
        expect(historyCoversYear([])).toBe(false)
    })

    it('is covered when the feed ends', () => {
        expect(historyCoversYear([page([row('QR_PAY')], false)])).toBe(true)
    })

    it('is covered once a row reaches before 2026', () => {
        expect(historyCoversYear([page([row('QR_PAY')])])).toBe(false)
        expect(
            historyCoversYear([page([row('QR_PAY')]), page([row('QR_PAY', { timestamp: new Date('2025-12-30') })])])
        ).toBe(true)
    })

    it('ignores open request links, which repeat on every page whatever their age', () => {
        const oldLink = row('P2P_REQUEST_FULFILL', { isRequestLink: true, timestamp: new Date('2024-01-01') })
        expect(historyCoversYear([page([row('QR_PAY'), oldLink])])).toBe(false)
    })
})
