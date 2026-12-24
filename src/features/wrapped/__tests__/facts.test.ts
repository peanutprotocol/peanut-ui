import { computeWrappedFacts, historyCoversYear, YEAR_END, type WrappedProfile } from '../facts'
import type { ChargeEntry, Payment } from '@/services/services.types'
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

    it('counts a sent link only once claimed, including legacy claim timestamps', () => {
        const rows = [
            row('SEND_LINK', { recipientAccount: user('pending') }),
            row('SEND_LINK', { status: 'CLAIMED', recipientAccount: user('claimed') }),
            row('SEND_LINK', { claimedAt: '2026-03-11T00:00:00Z', recipientAccount: user('legacy') }),
            row('SEND_LINK_CLAIM', { userRole: 'RECIPIENT', senderAccount: user('sender') }),
        ]
        expect(computeWrappedFacts(rows, profile())).toMatchObject({ total: 3, peers: 3 })
    })

    it('counts settled card authorizations and skips pending holds', () => {
        const rows = [
            row('CARD_SPEND_AUTH', { status: 'PENDING' }),
            row('CARD_SPEND_AUTH', { status: 'approved' }),
            row('CARD_SPEND_AUTH', { extraData: { intentStatus: 'AWAITING_SETTLEMENT' } }),
            row('CARD_SPEND_AUTH', { extraData: { intentStatus: 'COMPLETED' } }),
        ]
        expect(computeWrappedFacts(rows, profile())).toMatchObject({ total: 1, cards: 1 })
    })

    it('skips funding, rewards, reversals, chargebacks and unpaid requests', () => {
        const rows = [
            row('INTERNAL_TRANSFER'),
            row('QR_PAY', { extraData: { provider: 'PEANUT' } }),
            row('REWARD_PAYOUT', { userRole: 'RECIPIENT' }),
            row('PERK_REWARD', { userRole: 'RECIPIENT' }),
            row('CARD_AUTH_REVERSAL'),
            row('CHARGEBACK'),
            row('REFUND', { userRole: 'RECIPIENT' }),
            row('P2P_REQUEST_FULFILL', { isRequestLink: true, extraData: { isRequestPotRollup: true } }),
        ]
        expect(computeWrappedFacts(rows, profile()).total).toBe(0)
    })

    it('counts each paid request charge once across repeated pot rows, on the payment date', () => {
        const charge = (
            uuid: string,
            createdAt: string,
            userId: string | null,
            status: Payment['status'] = 'SUCCESSFUL'
        ) =>
            ({
                uuid,
                status: 'COMPLETED',
                payments: [
                    {
                        status,
                        createdAt,
                        payerAccount: { userId, identifier: 'payer', type: 'WALLET_SMART', user: null },
                    } as Payment,
                ],
            }) as ChargeEntry
        const pot = (charges: ChargeEntry[]) =>
            row('P2P_REQUEST_FULFILL', {
                uuid: 'same-request',
                timestamp: new Date('2027-01-02T00:00:00Z'),
                userRole: 'RECIPIENT',
                status: 'OPEN',
                isRequestLink: true,
                extraData: { isRequestPotRollup: true },
                charges,
            })
        const first = charge('one', '2026-01-01T00:00:00Z', 'ana')
        const second = charge('two', '2026-12-31T23:59:59Z', null)
        const facts = computeWrappedFacts(
            [
                pot([second, charge('late', '2027-01-01T00:00:00Z', 'bo')]),
                pot([
                    second,
                    first,
                    charge('failed', '2026-02-01T00:00:00Z', 'bo', 'FAILED'),
                    charge('self', '2026-02-01T00:00:00Z', ME),
                    { ...first, uuid: 'refunded', status: 'REFUNDED' },
                ]),
                row('DIRECT_TRANSFER', { recipientAccount: user('ana') }),
            ],
            profile()
        )
        expect(facts).toMatchObject({ total: 3, activeDays: 3, peers: 1, mutual: true, purchaseDays: 0 })
        expect(facts.months).toEqual([1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1])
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
        const edgeGrants = [
            '2025-12-31T23:59:59Z',
            '2026-01-01T00:00:00Z',
            '2026-12-31T23:59:59Z',
            '2027-01-01T00:00:00Z',
        ].map((earnedAt, i) => ({ ...badges[1], code: 'badge-' + i, earnedAt }))
        const member = profile()
        member.user.badges = edgeGrants
        expect(computeWrappedFacts([], member).badges).toBe(2)
        member.user.badges = [edgeGrants[0], edgeGrants[3]]
        expect(computeWrappedFacts([], member).badges).toBe(0)

        const newcomer = computeWrappedFacts(
            [],
            profile(
                { invitedBy: 'kush', invitesSent, user: { badges } as WrappedProfile['user'] },
                '2026-02-01T00:00:00Z'
            ),
            YEAR_END - 1
        )
        expect(newcomer).toMatchObject({ invited: true, joins: 1, badges: 1, joinedThisYear: true })

        // an older account's invitees carry no join date, so the 2026 count stays unknown
        const veteran = computeWrappedFacts([], profile({ invitesSent }), YEAR_END - 1)
        expect(veteran).toMatchObject({ invited: false, joins: 0, joinedThisYear: false })
    })

    it('cannot attribute undated joins to 2026 after the year ends', () => {
        const inviter = profile({ invitesSent: [{ inviteeId: 'a', inviteeUsername: 'ana' }] }, '2026-02-01')
        expect(computeWrappedFacts([], inviter, YEAR_END - 1).joins).toBe(1)
        expect(computeWrappedFacts([], inviter, YEAR_END).joins).toBe(0)
    })
})

describe('historyCoversYear', () => {
    const uuid = '11111111-1111-4111-8111-111111111111'
    const page = (entries: HistoryEntry[], hasMore = true, cursor?: string) => ({ entries, hasMore, cursor })

    it('needs at least one page', () => {
        expect(historyCoversYear([])).toBe(false)
    })

    it('is covered when the feed ends', () => {
        expect(historyCoversYear([page([row('QR_PAY')], false)])).toBe(true)
    })

    it('continues past pre-2026 cursors because completion dates can be later', () => {
        const old = row('PERK_REWARD', { timestamp: new Date('2025-12-30') })
        const boundary = page([old], true, `2026-01-01T00:00:00.000Z::${uuid}`)
        expect(historyCoversYear([boundary])).toBe(false)
        expect(historyCoversYear([boundary, page([], true, `2025-12-31T23:59:59.999Z::${uuid}`)])).toBe(false)
    })

    it.each([undefined, 'opaque', '2025-01-01', '2025-12-01T00:00:00.000Z::invalid', `bad::${uuid}`])(
        'cannot prove coverage with cursor %s',
        (cursor) => {
            const old = row('QR_PAY', { timestamp: new Date('2025-12-01') })
            expect(historyCoversYear([page([old], true, cursor)])).toBe(false)
        }
    )

    it('rejects a stalled cursor even if it looks old', () => {
        const repeated = page([], true, `2025-12-31T23:59:59.999Z::${uuid}`)
        expect(historyCoversYear([repeated, repeated])).toBe(false)
    })

    it('ignores open request links, which repeat on every page whatever their age', () => {
        const oldLink = row('P2P_REQUEST_FULFILL', { isRequestLink: true, timestamp: new Date('2024-01-01') })
        expect(historyCoversYear([page([row('QR_PAY'), oldLink])])).toBe(false)
    })
})
