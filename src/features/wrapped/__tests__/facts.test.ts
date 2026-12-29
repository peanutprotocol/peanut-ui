import { computeWrappedFacts, type WrappedProfile } from '../facts'
import { YEAR_END } from '../season'
import { identity } from '../story'
import type { HistoryEntry } from '@/utils/history.utils'
import type { ChargeEntry, Payment } from '@/services/services.types'
import { ME, profile, quiet, row, type Overrides } from '../testFixtures'

const forMember = (...entries: HistoryEntry[]) => computeWrappedFacts(entries, profile())

const user = (id: string, username = id) => ({
    identifier: id,
    type: 'peanut-wallet',
    isUser: true,
    userId: id,
    username,
})

it('returns honest zeros for an empty year', () => {
    expect(computeWrappedFacts([], profile())).toEqual(quiet)
})

it('counts only rows inside 2026', () => {
    const facts = forMember(
        row('QR_PAY', { timestamp: new Date('2025-12-31T23:59:59Z') }),
        row('QR_PAY', { timestamp: new Date('2026-01-01T00:00:00Z') }),
        row('QR_PAY', { timestamp: new Date('2026-12-31T23:59:59Z') }),
        row('QR_PAY', { timestamp: new Date('2027-01-01T03:00:00Z') })
    )
    expect(facts.total).toBe(2)
    expect(facts.months[0]).toBe(1)
    expect(facts.months[11]).toBe(1)
    expect(facts.activeDays).toBe(2)
    expect(facts.weeks?.map((week) => week.start)).toEqual(['2025-12-29', '2026-12-28'])
})

it('counts the last evening in Argentina and Brazil as December 31', () => {
    const pay = (time: string) =>
        row('QR_PAY', { timestamp: new Date(time), currency: { code: 'ARS', amount: '1520' } })
    const lunch = pay('2026-12-31T15:00:00Z')
    const facts = forMember(lunch, pay('2027-01-01T01:00:00Z'), pay('2027-01-01T02:59:59Z'))
    expect(facts).toMatchObject({ total: 3, activeDays: 1, purchaseDays: 1, countries: ['AR'] })
    expect(facts.months).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3])
    expect(facts.weeks).toEqual([{ start: '2026-12-28', countries: ['AR'], dual: false }])
})

it.each([
    ['2027-01-01T00:30:00Z', true],
    ['2027-01-01T04:00:00Z', false],
])('knows whether a member who joins at %s joined in 2026', (createdAt, joined) => {
    expect(computeWrappedFacts([], profile({}, createdAt)).joinedThisYear).toBe(joined)
})

it('groups activity by UTC Monday and stamps only purchases, once per country per week', () => {
    const sunday = new Date('2026-03-15T23:59:59Z')
    const monday = new Date('2026-03-16T00:00:00Z')
    const usd = { cardLocalCurrency: 'usd', cardLocalAmount: '420', merchantCountry: 'USA' }
    const facts = forMember(
        row('ONRAMP', { timestamp: monday, userRole: 'RECIPIENT', currency: { code: 'ARS', amount: '1520' } }),
        row('CARD_SPEND_CLEAR', { timestamp: sunday, extraData: usd }),
        row('CARD_SPEND_CLEAR', { extraData: usd }),
        row('QR_PAY', { currency: { code: 'ars', amount: '1520' } })
    )
    expect(facts.weeks).toEqual([
        { start: '2026-03-09', countries: ['AR', 'US'], dual: true },
        { start: '2026-03-16', countries: [], dual: false },
    ])
})

it.each(['PAYMENT_PROCESSED', 'payment_processed'])(
    'counts a settled Bridge deposit (%s) with an ARS purchase',
    (state) => {
        const deposit = row('ONRAMP', {
            userRole: 'RECIPIENT',
            status: state as HistoryEntry['status'],
            extraData: { bridgeFlow: 'ONRAMP' },
            currency: { code: 'USD', amount: '10' },
        })
        const pesos = row('QR_PAY', { currency: { code: 'ARS', amount: '1200' } })
        expect(forMember(deposit, pesos)).toMatchObject({
            total: 2,
            bankIn: 1,
            weeks: [{ countries: ['AR'], dual: true }],
        })
    }
)

it('requires explicit fiat amounts in the same week, excluding holds and USD display values', () => {
    const display = { code: 'USD', amount: '12' }
    const pesos = row('ONRAMP', { userRole: 'RECIPIENT', currency: { code: 'ARS', amount: '15000' } })
    const bank = row('OFFRAMP', { extraData: { bridgeFlow: 'OFFRAMP' }, currency: display })
    const facts = forMember(
        pesos,
        row('CRYPTO_DEPOSIT', { userRole: 'RECIPIENT', currency: display }),
        row('DIRECT_TRANSFER', { currency: display }),
        row('CARD_SPEND_CLEAR', { currency: display, extraData: { cardLocalCurrency: 'USD', cardLocalAmount: '0' } }),
        row('CARD_SPEND_AUTH', { status: 'PENDING', extraData: { cardLocalCurrency: 'USD', cardLocalAmount: '20' } }),
        row('QR_PAY', { currency: display }),
        row('OFFRAMP', { currency: display })
    )
    expect(facts.weeks).toEqual([{ start: '2026-03-09', countries: [], dual: false }])
    expect(forMember(pesos, bank).weeks).toEqual([{ start: '2026-03-09', countries: [], dual: true }])
})

it('exposes only the highest distinct-day card count for a named merchant', () => {
    const visit = (day: number, merchantName: string) =>
        row('CARD_SPEND_CLEAR', { timestamp: new Date(Date.UTC(2026, 2, day)), extraData: { merchantName } })
    const facts = forMember(
        visit(1, 'Corner Coffee'),
        visit(1, 'Corner Coffee'),
        visit(2, ' CORNER COFFEE '),
        visit(3, 'Other shop'),
        visit(4, ' '),
        visit(5, ' '),
        visit(6, ' '),
        row('CARD_SPEND_CLEAR', { status: 'REFUNDED', extraData: { merchantName: 'Corner Coffee' } })
    )
    expect(facts.repeatVisits).toBe(2)
    expect(JSON.stringify(facts)).not.toMatch(/corner|coffee|other shop/i)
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
    expect(forMember(row('CARD_SPEND_CLEAR', overrides as Overrides)).total).toBe(0)
})

it('counts claimed links including legacy claims', () => {
    const rows = [
        row('SEND_LINK', { recipientAccount: user('pending') }),
        row('SEND_LINK', { status: 'CLAIMED', recipientAccount: user('claimed') }),
        row('SEND_LINK', { claimedAt: '2026-03-11T00:00:00Z', recipientAccount: user('legacy') }),
        row('SEND_LINK_CLAIM', { userRole: 'RECIPIENT', senderAccount: user('sender') }),
    ]
    expect(forMember(...rows)).toMatchObject({ total: 3, peers: 3 })
})

it('counts settled card authorizations and skips pending holds', () => {
    const rows = [
        row('CARD_SPEND_AUTH', { status: 'PENDING' }),
        row('CARD_SPEND_AUTH', { status: 'approved' }),
        row('CARD_SPEND_AUTH', { extraData: { intentStatus: 'AWAITING_SETTLEMENT' } }),
        row('CARD_SPEND_AUTH', { extraData: { intentStatus: 'COMPLETED' } }),
    ]
    expect(forMember(...rows)).toMatchObject({ total: 1, cards: 1 })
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
    expect(forMember(...rows).total).toBe(0)
})

it('counts pot payments once by payment date', () => {
    const charge = (uuid: string, createdAt: string, userId: string | null, status: Payment['status'] = 'SUCCESSFUL') =>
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
    const facts = forMember(
        pot([second, charge('late', '2027-01-01T03:00:00Z', 'bo')]),
        pot([
            second,
            first,
            charge('failed', '2026-02-01T00:00:00Z', 'bo', 'FAILED'),
            charge('self', '2026-02-01T00:00:00Z', ME),
            { ...first, uuid: 'refunded', status: 'REFUNDED' },
        ]),
        row('DIRECT_TRANSFER', { recipientAccount: user('ana') })
    )
    expect(facts).toMatchObject({ total: 3, activeDays: 3, peers: 1, mutual: true, purchaseDays: 0 })
    expect(facts).toMatchObject({ sent: 1, received: 2 })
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
    expect(forMember(...rows).total).toBe(0)
})

it('dedupes repeated pages and both legs of one card spend', () => {
    const auth = row('CARD_SPEND_AUTH', { extraData: { rainTransactionId: 'rain-1', merchantCountry: 'USA' } })
    const clear = row('CARD_SPEND_CLEAR', { extraData: { parentRainTxId: 'rain-1', merchantCountry: 'USA' } })
    const facts = computeWrappedFacts([auth, auth, clear], profile())
    expect(facts).toMatchObject({ cards: 1, total: 1 })
    expect(facts.countries).toEqual(['US'])
})

it('keeps unknown card country placeholders out of the passport', () => {
    const rows = ['AR', 'BR', 'XX', 'ZZ'].map((merchantCountry) =>
        row('CARD_SPEND_CLEAR', { extraData: { merchantCountry } })
    )
    const facts = forMember(...rows)
    expect(facts.countries).toEqual(['AR', 'BR'])
    expect(facts.weeks?.[0].countries).toEqual(['AR', 'BR'])
})

it('uses alpha-2 countries for purchases only', () => {
    const facts = forMember(
        row('CARD_SPEND_CLEAR', { extraData: { merchantCountry: 'de' } }),
        row('CARD_SPEND_CLEAR', { extraData: { merchantCountry: 'Narnia' } }),
        row('QR_PAY', { currency: { amount: '1000', code: 'ARS' } }),
        row('QR_PAY', { currency: { amount: '50', code: 'BRL' }, extraData: { paymentMethod: 'PIX' } }),
        row('QR_PAY', { currency: { amount: '5', code: 'EUR' } }),
        row('QR_PAY', {
            currency: { amount: '5', code: 'MXN' },
            recipientAccount: { identifier: '123', type: 'pix', isUser: false, fullName: 'Ana' },
        }),
        row('OFFRAMP', { currency: { amount: '5', code: 'COP' } })
    )
    expect(facts.countries).toEqual(['AR', 'BR', 'DE'])
    expect(facts).toMatchObject({ cards: 2, qr: 3, bankOut: 1, total: 7 })
})

it('counts purchase days apart from active days, in UTC', () => {
    const facts = forMember(
        row('CARD_SPEND_CLEAR', { timestamp: new Date('2026-05-01T23:30:00Z') }),
        row('QR_PAY', { timestamp: new Date('2026-05-01T01:00:00Z') }),
        row('ONRAMP', { userRole: 'RECIPIENT', timestamp: new Date('2026-05-02T00:10:00Z') })
    )
    expect(facts).toMatchObject({ activeDays: 2, purchaseDays: 1 })
    expect(facts.months[4]).toBe(3)
})

it('counts bank and crypto money in by direction', () => {
    const facts = forMember(
        row('ONRAMP', { userRole: 'RECIPIENT' }),
        // the user's own bank account on the other side is still a deposit
        row('ONRAMP', { userRole: 'RECIPIENT', senderAccount: user(ME) }),
        row('ONRAMP', { userRole: 'RECIPIENT', extraData: { depositKind: 'verification' } }),
        row('CRYPTO_DEPOSIT', {
            userRole: 'RECIPIENT',
            senderAccount: { identifier: '0xabc', type: 'evm', isUser: false },
        }),
        row('CRYPTO_WITHDRAW', { userRole: 'RECIPIENT', senderAccount: user('friend') }),
        row('CRYPTO_WITHDRAW')
    )
    expect(facts).toMatchObject({ bankIn: 2, cryptoIn: 2, total: 5 })
})

it('counts distinct Peanut peers and finds a mutual one', () => {
    const rows = [
        row('DIRECT_TRANSFER', { recipientAccount: user('ana') }),
        row('DIRECT_TRANSFER', { recipientAccount: user('ana') }),
        row('DIRECT_TRANSFER', { recipientAccount: user('bo') }),
        row('SEND_LINK', { status: 'CLAIMED', recipientAccount: { identifier: 'x', type: 'bank', isUser: false } }),
    ]
    const oneWay = forMember(...rows)
    expect(oneWay).toMatchObject({ peers: 2, mutual: false, total: 4 })

    const back = row('P2P_REQUEST_FULFILL', { userRole: 'RECIPIENT', senderAccount: user('bo') })
    const both = forMember(...rows, back)
    expect(both).toMatchObject({ peers: 2, mutual: true, sent: 4, received: 1 })
})

it('reads invites and badges from the profile', () => {
    const grant = {
        code: 'CARD_PIONEER',
        name: 'Card',
        description: null,
        iconUrl: null,
        color: null,
        earnedAt: '2026-02-02',
    }
    const badges = [grant, { ...grant, code: 'BETA_TESTER' }, { ...grant, code: 'HIDDEN', isVisible: false }]
    const invitesSent = [
        { inviteeId: 'a', inviteeUsername: 'ana' },
        { inviteeId: 'b', inviteeUsername: '' },
    ]
    const edgeGrants = [
        '2025-12-31T23:59:59Z',
        '2026-01-01T00:00:00Z',
        '2026-12-31T23:59:59Z',
        '2027-01-01T03:00:00Z',
    ].map((earnedAt, i) => ({ ...badges[1], code: 'badge-' + i, earnedAt }))
    const member = profile()
    member.user.badges = edgeGrants
    expect(computeWrappedFacts([], member).badges).toBe(2)
    member.user.badges = [edgeGrants[0], edgeGrants[3]]
    expect(computeWrappedFacts([], member).badges).toBe(0)

    const newcomer = computeWrappedFacts(
        [],
        profile({ invitedBy: 'kush', invitesSent, user: { badges } as WrappedProfile['user'] }, '2026-02-01T00:00:00Z'),
        YEAR_END - 1
    )
    expect(newcomer).toMatchObject({ invited: true, joins: 1, badges: 1, joinedThisYear: true })

    // Older accounts lack dated invitations.
    const veteran = computeWrappedFacts([], profile({ invitesSent }), YEAR_END - 1)
    expect(veteran).toMatchObject({ invited: false, joins: 0, joinedThisYear: false })
})

it.each([
    ['2026-12-31T23:59:00Z', 1],
    ['2027-01-01T00:30:00Z', 1],
    ['2027-01-01T02:59:00Z', 1],
    ['2027-01-01T03:00:00Z', 1],
    ['2027-01-15T12:00:00Z', 1],
    ['2027-01-31T23:59:00Z', 1],
    ['2027-02-01T03:00:00Z', 0],
])('keeps the friends of a 2026 member while Home offers Wrapped (%s)', (now, joins) => {
    const invitesSent = [{ inviteeId: 'a', inviteeUsername: 'ana' }]
    const asOf = Date.parse(now)
    const facts = computeWrappedFacts([], profile({ invitesSent }, '2026-02-01'), asOf)
    expect(facts.joins).toBe(joins)
    expect(identity(facts)).toBe(joins ? 'host' : 'class')
    expect(computeWrappedFacts([], profile({ invitesSent }), asOf).joins).toBe(0)
})

it('ignores test deposits even with normal senders', () => {
    const facts = forMember(
        row('CRYPTO_DEPOSIT', { userRole: 'RECIPIENT', amount: '0' }),
        row('CRYPTO_DEPOSIT', { userRole: 'RECIPIENT', extraData: { usdAmount: '0' } })
    )
    expect(facts).toEqual(quiet)
})

it('does not award Brazilian purchase stickers for a Pix key without a lookup', () => {
    const facts = forMember(
        ...['recipient@example.test', '+5511999999999', 'f1b09681-86d4-45fa-872b-4'].map((identifier) =>
            row('QR_PAY', {
                extraData: { provider: 'MANTECA', paymentMethod: 'PIX' },
                recipientAccount: { identifier, type: 'pix', isUser: false },
            })
        )
    )
    expect(facts).toMatchObject({ total: 3, qr: 0, countries: [] })
})

it('never counts a Wrapped badge, so receiving one cannot change the title it is for', () => {
    const member = profile()
    member.user.badges = [
        {
            code: 'WRAPPED_2026_HOST',
            name: 'Party starter',
            description: null,
            earnedAt: '2026-12-30T12:00:00Z',
            isVisible: true,
        },
    ] as WrappedProfile['user']['badges']
    expect(computeWrappedFacts([], member).badges).toBe(0)
})
