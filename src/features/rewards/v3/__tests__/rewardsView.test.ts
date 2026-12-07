import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { InvitedFriendStatus, RewardDisplayState, RewardReason, SpendBand } from '@/constants/api-enums.generated'
import en from '@/i18n/app/messages/en.json'
import es419 from '@/i18n/app/messages/es-419.json'
import esAR from '@/i18n/app/messages/es-AR.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import {
    REWARDS_ALL_STATES,
    REWARDS_EXAMPLE,
    REWARDS_LEGACY,
    REWARDS_NEW_INVITER,
    REWARDS_PAYBACKS,
} from '../__fixtures__/rewards'
import {
    balanceExpiry,
    CIRCLE_CENTRE_ID,
    CIRCLE_DOTS_PER_FRIEND,
    CIRCLE_MAX_FRIENDS,
    CIRCLE_MAX_NODES,
    circleGraph,
    circleHiddenFriends,
    friendFacts,
    friendRewardTotals,
    friendRingProgress,
    friendRowLine,
    friendStatusKey,
    paybackReceiptPath,
    rewardBadge,
    rewardExplainer,
    rewardHistoryRows,
    rewardReasonLabel,
    rewardsEmpty,
    rewardsOfferStopped,
    rewardsShowMoney,
    spendBandKey,
    spendableUsd,
} from '../rewardsView'

const catalog = en.referralRewards as Record<string, unknown>
const EXPIRY = '2027-03-05T12:00:00.000Z'

describe('balanceExpiry', () => {
    it('is the amount that expires first and its date, the only line under the balance', () => {
        expect(balanceExpiry(REWARDS_EXAMPLE.balance)).toEqual({ amountUsd: 20, at: EXPIRY })
    })

    it('is the old balance for a migrated v2 user, whose lots expire first', () => {
        expect(balanceExpiry(REWARDS_LEGACY.balance)).toEqual({ amountUsd: 12.4, at: '2026-12-31T12:00:00.000Z' })
    })

    it('is null when nothing expires', () => {
        expect(balanceExpiry({ availableUsd: 0, lockedUsd: 30, inReviewUsd: 20, nextExpiry: null })).toBeNull()
        expect(
            balanceExpiry({
                availableUsd: 5,
                lockedUsd: 0,
                inReviewUsd: 0,
                nextExpiry: { amountUsd: 0, expiresAt: EXPIRY },
            })
        ).toBeNull()
    })

    it('floors like the balance, so an expiry never reads more than "You have"', () => {
        expect(
            balanceExpiry({
                availableUsd: 19.999,
                lockedUsd: 0,
                inReviewUsd: 0,
                nextExpiry: { amountUsd: 19.999, expiresAt: EXPIRY },
            })
        ).toEqual({ amountUsd: 19.99, at: EXPIRY })
    })
})

describe('spendableUsd', () => {
    it.each([
        [8.2, 8.2],
        [4.35, 4.35],
        [1.15, 1.15],
        [0.29, 0.29],
        [24.999, 24.99],
        [30, 30],
        [1.0095, 1],
        [24.9995, 24.99],
    ])('%s floors to %s: never a cent lost to float error, never a cent more than is spendable', (usd, shown) => {
        expect(spendableUsd(usd)).toBe(shown)
    })
})

describe('spendBandKey', () => {
    it.each(Object.values(SpendBand))('%s reads as a band, never an exact spend', (band) => {
        expect(catalog[spendBandKey(band)]).toEqual(expect.any(String))
    })

    it('prints the three bands decisions.md names', () => {
        expect(Object.values(SpendBand).map((band) => catalog[spendBandKey(band)])).toEqual([
            'Under $100',
            '$100 - $10k',
            '$10k+',
        ])
    })
})

describe('friendStatusKey', () => {
    it('gives each status its own word', () => {
        const words = Object.values(InvitedFriendStatus).map((status) => catalog[friendStatusKey(status)])
        expect(words).toEqual(['Signed up', 'Active', 'Dormant'])
    })
})

describe('friendFacts', () => {
    it('shows band, next step and earned on web while the offer runs', () => {
        expect(friendFacts(true, false)).toEqual({ spendBand: true, nextStep: true, earned: true })
    })

    it('shows no band, no next step and nothing earned on ios, stopped or not', () => {
        expect(friendFacts(false, false)).toEqual({ spendBand: false, nextStep: false, earned: false })
        expect(friendFacts(false, true)).toEqual({ spendBand: false, nextStep: false, earned: false })
    })

    it('drops only the next step when the offer is stopped', () => {
        expect(friendFacts(true, true)).toEqual({ spendBand: true, nextStep: false, earned: true })
    })
})

describe('rewardsOfferStopped', () => {
    it('stops when either the api or the config says so', () => {
        expect(rewardsOfferStopped(false, false)).toBe(false)
        expect(rewardsOfferStopped(true, false)).toBe(true)
        expect(rewardsOfferStopped(false, true)).toBe(true)
    })
})

describe('friendRewardTotals', () => {
    const [sam, mia, , ben] = REWARDS_EXAMPLE.friends

    it('counts a LOCKED reward as on the way, not earned (round 6 F2)', () => {
        expect(friendRewardTotals(sam.id, REWARDS_EXAMPLE.rewards)).toEqual({
            earnedUsd: 0,
            onTheWayUsd: 20,
            inReviewUsd: 0,
        })
    })

    it('keeps the held amount out of earned, so the sheet never counts it twice (F1 keeps both rows)', () => {
        // mia: SPENT 20 earned, LOCKED 10 on the way, IN_REVIEW 20 held
        expect(friendRewardTotals(mia.id, REWARDS_EXAMPLE.rewards)).toEqual({
            earnedUsd: 20,
            onTheWayUsd: 10,
            inReviewUsd: 20,
        })
    })

    it('counts every unlocked state as earned and never a refused one', () => {
        const forfeited = { ...REWARDS_EXAMPLE.rewards[4], id: 'x', state: 'FORFEITED' as const }
        const expired = { ...REWARDS_EXAMPLE.rewards[4], id: 'y', state: 'EXPIRED' as const, amountUsd: 5 }
        const totals = friendRewardTotals(ben.id, [...REWARDS_EXAMPLE.rewards, forfeited, expired])
        expect(totals.earnedUsd).toBe(20 + 1000 + 10 + 20 + 5)
        expect(totals.onTheWayUsd).toBe(0)
    })

    it('floors like the balance, so the sheet and the balance agree on the same amount', () => {
        const held = { ...REWARDS_EXAMPLE.rewards[0], amountUsd: 1.0095 }
        expect(friendRewardTotals(held.friendId!, [held]).inReviewUsd).toBe(1)
    })
})

describe('rewardBadge', () => {
    it.each(Object.values(RewardDisplayState))('%s has one badge whose word the catalog holds', (state) => {
        expect(catalog[rewardBadge(state).key]).toEqual(expect.any(String))
    })

    it('takes the design.md colours: grey on the way, blue pending, green available, grey expired, red refused', () => {
        const badge = (state: RewardDisplayState) => {
            const { status, key } = rewardBadge(state)
            return [status, catalog[key]]
        }
        expect(badge('LOCKED')).toEqual(['neutral', 'On the way'])
        expect(badge('IN_REVIEW')).toEqual(['processing', 'Pending'])
        expect(badge('AVAILABLE')).toEqual(['completed', 'Available'])
        expect(badge('EXPIRING')).toEqual(['completed', 'Available'])
        expect(badge('EXPIRED')).toEqual(['neutral', 'Expired'])
        expect(badge('FORFEITED')).toEqual(['failed', 'Not approved'])
        expect(badge('SPENT')).toEqual(['neutral', 'Spent'])
    })
})

describe('rewardExplainer', () => {
    it('opens How rewards work from a waiting row and the refusal sheet from a refused one; nothing else takes a tap', () => {
        expect(Object.values(RewardDisplayState).map((state) => [state, rewardExplainer(state)])).toEqual([
            ['LOCKED', 'howItWorks'],
            ['AVAILABLE', null],
            ['EXPIRING', null],
            ['IN_REVIEW', 'howItWorks'],
            ['SPENT', null],
            ['EXPIRED', null],
            ['FORFEITED', 'notApproved'],
        ])
    })
})

describe('rewardHistoryRows', () => {
    it('puts the waiting rewards first, then the latest', () => {
        const rows = rewardHistoryRows(REWARDS_ALL_STATES.rewards, REWARDS_ALL_STATES.friends, [])
        expect(rows.map((row) => row.state)).toEqual(['IN_REVIEW', 'LOCKED', 'FORFEITED', 'AVAILABLE', 'EXPIRED'])
        expect(rows.slice(0, 3).map((row) => row.id.slice(-3))).toEqual(['101', '103', '112'])
    })

    it('reads the old v2 lots as one "Old balance" row with their sum', () => {
        const rows = rewardHistoryRows(REWARDS_LEGACY.rewards, REWARDS_LEGACY.friends, [])
        expect(rows).toEqual([
            {
                kind: 'reward',
                id: expect.any(String),
                reason: { key: 'reasonInvite', handle: 'sam' },
                state: 'AVAILABLE',
                amountUsd: 20,
            },
            {
                kind: 'reward',
                id: 'legacy-stateAvailable',
                reason: { key: 'reasonLegacy' },
                state: 'AVAILABLE',
                amountUsd: 12.4,
            },
        ])
    })

    it('keeps an old lot with another badge on its own row', () => {
        const [referral, airdrop] = REWARDS_LEGACY.rewards.slice(1)
        const rows = rewardHistoryRows([referral, { ...airdrop, state: 'SPENT' }], [], [])
        expect(rows.map((row) => [row.kind === 'reward' && row.reason.key, row.state, row.amountUsd])).toEqual([
            ['reasonLegacy', 'AVAILABLE', 8.4],
            ['reasonLegacy', 'SPENT', 4],
        ])
    })
})

describe('rewardHistoryRows with paybacks (TASK-25308)', () => {
    it('puts a payback on its way with the waiting rewards and a paid one by its date among the rest', () => {
        const rows = rewardHistoryRows(REWARDS_PAYBACKS.rewards, REWARDS_PAYBACKS.friends, REWARDS_PAYBACKS.paybacks)
        expect(rows.map((row) => [row.kind, row.state])).toEqual([
            ['reward', 'IN_REVIEW'],
            ['payback', 'PENDING'],
            ['reward', 'AVAILABLE'],
            ['reward', 'AVAILABLE'],
            ['payback', 'PAID'],
            ['reward', 'SPENT'],
            ['reward', 'SPENT'],
        ])
    })

    it('keeps the payment id, kind and amount the receipt link needs', () => {
        const [pending] = rewardHistoryRows([], [], REWARDS_PAYBACKS.paybacks)
        expect(pending).toEqual({
            kind: 'payback',
            id: 'fixture-qr-avenia',
            paymentKind: 'QR_PAY',
            state: 'PENDING',
            amountUsd: 2.5,
        })
    })
})

describe('paybackReceiptPath', () => {
    it("is the payment's receipt, with the kind the receipt page reads", () => {
        expect(paybackReceiptPath({ id: 'card-1', paymentKind: 'CARD_SPEND_AUTH' })).toBe(
            '/receipt/card-1?kind=CARD_SPEND_AUTH'
        )
        expect(paybackReceiptPath({ id: 'qr-1', paymentKind: 'QR_PAY' })).toBe('/receipt/qr-1?kind=QR_PAY')
    })
})

describe('rewardsEmpty', () => {
    it('is true only with no reward and nobody invited', () => {
        expect(rewardsEmpty(REWARDS_NEW_INVITER)).toBe(true)
        expect(rewardsEmpty(REWARDS_EXAMPLE)).toBe(false)
        expect(rewardsEmpty({ rewards: REWARDS_EXAMPLE.rewards, friends: [] })).toBe(false)
        expect(rewardsEmpty({ rewards: [], friends: REWARDS_EXAMPLE.friends })).toBe(false)
    })
})

describe('rewardReasonLabel', () => {
    const friends = REWARDS_EXAMPLE.friends

    it.each(Object.values(RewardReason))('%s has a label the catalog holds', (reason) => {
        for (const friendId of [null, friends[0].id]) {
            expect(catalog[rewardReasonLabel({ reason, friendId }, friends).key]).toEqual(expect.any(String))
        }
    })

    it('names no amount: what a step pays differs per market', () => {
        expect(catalog.reasonFriend).not.toMatch(/\$|\d|\{/)
    })

    it('names the old v2 balance and the old airdrop "Old balance"', () => {
        expect(rewardReasonLabel({ reason: 'LEGACY_REFERRAL', friendId: null }, friends)).toEqual({
            key: 'reasonLegacy',
        })
        expect(rewardReasonLabel({ reason: 'LEGACY_AIRDROP', friendId: null }, friends)).toEqual({
            key: 'reasonLegacy',
        })
        expect(catalog.reasonLegacy).toBe('Old balance')
    })

    it('names the friend an invite Reward came from', () => {
        expect(rewardReasonLabel({ reason: 'REFERRAL_INVITER', friendId: friends[0].id }, friends)).toEqual({
            key: 'reasonInvite',
            handle: 'sam',
        })
        expect(rewardReasonLabel({ reason: 'REFERRAL_INVITER', friendId: 'gone' }, friends)).toEqual({
            key: 'reasonInviteNoFriend',
        })
    })
})

describe('rewardsShowMoney', () => {
    it('hides dollars on iOS until the store allows them', () => {
        expect(rewardsShowMoney(false, false)).toBe(true)
        expect(rewardsShowMoney(true, false)).toBe(false)
        expect(rewardsShowMoney(true, true)).toBe(true)
    })
})

describe('copy', () => {
    it.each([
        ['en', en],
        ['es-419', es419],
        ['es-AR', esAR],
        ['pt-BR', ptBR],
    ])('%s never promises an instant reward and never mentions points', (_locale, messages) => {
        // the friend row's "Next: $250 spent → +$10" keeps its arrow: Konrad asked for that string (review, TASK-25297)
        const { friendNext: _friendNext, ...rest } =
            (messages as { referralRewards?: Record<string, unknown> }).referralRewards ?? {}
        const strings = JSON.stringify(rest).toLowerCase()
        expect(strings).not.toMatch(/instant|immediately|right away|point|inmediat|al instante|na hora|punto|ponto/)
    })

    it.each([
        ['en', en],
        ['es-419', es419],
        ['es-AR', esAR],
        ['pt-BR', ptBR],
    ])('%s has no en dash, em dash or arrow (handoff 6 dec)', (_locale, messages) => {
        // the friend row's "Next: $250 spent → +$10" keeps its arrow: Konrad asked for that string (review, TASK-25297)
        const { friendNext: _friendNext, ...rest } =
            (messages as { referralRewards?: Record<string, unknown> }).referralRewards ?? {}
        const strings = JSON.stringify(rest)
        expect(strings).not.toMatch(/[\u2013\u2014\u2192]/)
    })

    it('drops "Rewards arrive after review." from the screen', () => {
        expect(catalog.afterReview).toBeUndefined()
    })
})

describe('REWARDS_EXAMPLE', () => {
    it('is the example the api contract publishes', () => {
        const spec = JSON.parse(readFileSync(join(process.cwd(), 'src/types/api.openapi.json'), 'utf8'))
        expect(REWARDS_EXAMPLE).toEqual(spec.paths['/rewards'].get.responses['200'].content['application/json'].example)
    })
})

describe('circleGraph', () => {
    const friend = (id: string, handle: string, invitedCount: number) => ({
        ...REWARDS_EXAMPLE.friends[0],
        id,
        handle,
        invitedCount,
    })

    it('is null with no friends, so no lone centre is drawn', () => {
        expect(circleGraph([])).toBeNull()
    })

    it('draws the centre, each friend, and one dot per person the friend invited', () => {
        const graph = circleGraph([friend('inv-a', 'sam', 2), friend('inv-b', 'tom', 0)])!
        expect(graph.nodes.map((n) => n.id)).toEqual([CIRCLE_CENTRE_ID, 'inv-a', 'inv-b', 'inv-a:0', 'inv-a:1'])
        expect(graph.edges.map((e) => [e.source, e.target])).toEqual([
            [CIRCLE_CENTRE_ID, 'inv-a'],
            [CIRCLE_CENTRE_ID, 'inv-b'],
            ['inv-a', 'inv-a:0'],
            ['inv-a', 'inv-a:1'],
        ])
        expect(graph.stats).toMatchObject({ totalNodes: 5, totalEdges: 4 })
    })

    it("a friend with hundreds of invites draws at most 10 dots and never pushes a later friend out of the graph's 200", () => {
        const friends = [
            friend('inv-big', 'sam', 250),
            ...Array.from({ length: 30 }, (_, i) => friend(`inv-${i}`, `f${i}`, 6)),
        ]
        const graph = circleGraph(friends)!
        // InvitesGraph keeps the first 200 nodes when none has points (a stable sort by 0)
        const kept = new Set(graph.nodes.slice(0, 200).map((n) => n.id))
        for (const f of friends) expect(kept.has(f.id)).toBe(true)
        expect(graph.nodes.filter((n) => n.id.startsWith('inv-big:'))).toHaveLength(CIRCLE_DOTS_PER_FRIEND)
        // 1 + 31 + 10 + 30 * 6 = 222 would pass the cut: the dot budget stops at 200
        expect(graph.nodes).toHaveLength(CIRCLE_MAX_NODES)
    })

    it('with 200 or more friends draws the first 150 and stays inside the 200 nodes InvitesGraph keeps', () => {
        const friends = Array.from({ length: 1_000 }, (_, i) => friend(`inv-${i}`, `f${i}`, 3))
        const graph = circleGraph(friends)!
        expect(graph.nodes.length).toBe(CIRCLE_MAX_NODES)
        const ids = new Set(graph.nodes.map((n) => n.id))
        expect(friends.filter((f) => ids.has(f.id))).toEqual(friends.slice(0, CIRCLE_MAX_FRIENDS))
        // every edge joins two drawn nodes, so InvitesGraph's own cut drops nothing
        expect(graph.edges.every((e) => ids.has(e.source) && ids.has(e.target))).toBe(true)
        // one edge from the centre to every drawn friend
        expect(graph.edges.filter((e) => e.source === CIRCLE_CENTRE_ID).map((e) => e.target)).toEqual(
            friends.slice(0, CIRCLE_MAX_FRIENDS).map((f) => f.id)
        )
        expect(circleHiddenFriends(friends)).toBe(850)
        expect(circleHiddenFriends(friends.slice(0, 150))).toBe(0)
    })

    it('names no node, and marks the centre, friends and dots apart', () => {
        const graph = circleGraph([friend('inv-a', 'sam', 1)])!
        const [centre, sam, dot] = graph.nodes
        expect(centre).toMatchObject({ username: '', radius: 16, outlined: true, fx: 0, fy: 0 })
        expect(sam.radius).toBeUndefined()
        expect(dot).toMatchObject({ username: '', radius: 5 })
        expect(graph.nodes.filter((n) => n.username !== '')).toEqual([])
        expect(JSON.stringify(graph)).not.toMatch(/sam|lastActiveAt|createdAt":"2/)
    })
})

describe('friend row line and ring', () => {
    const next = { spendUsd: 250, inviterRewardUsd: 10, progress: 0.5 }

    it('reads the next step while the offer runs, or that every step is done', () => {
        expect(friendRowLine({ status: 'ACTIVE', nextStep: next }, true, false)).toEqual({
            key: 'friendNext',
            ...next,
        })
        expect(friendRowLine({ status: 'DORMANT', nextStep: null }, true, false)).toEqual({ key: 'friendAllStepsDone' })
    })

    it('falls back to the activity once the offer stops, and on ios', () => {
        expect(friendRowLine({ status: 'ACTIVE', nextStep: next }, true, true)).toEqual({ key: 'statusActive' })
        expect(friendRowLine({ status: 'SIGNED_UP', nextStep: next }, false, false)).toEqual({ key: 'statusSignedUp' })
    })

    it('draws the ring only for a next step with progress, and never without money or offer', () => {
        expect(friendRingProgress({ nextStep: next }, true, false)).toBe(0.5)
        expect(friendRingProgress({ nextStep: null }, true, false)).toBe(0)
        expect(friendRingProgress({ nextStep: next }, true, true)).toBe(0)
        expect(friendRingProgress({ nextStep: next }, false, false)).toBe(0)
    })
})
