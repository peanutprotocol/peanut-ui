import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { InvitedFriendStatus, RewardDisplayState, RewardReason, SpendBand } from '@/constants/api-enums.generated'
import en from '@/i18n/app/messages/en.json'
import es419 from '@/i18n/app/messages/es-419.json'
import esAR from '@/i18n/app/messages/es-AR.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import zhHans from '@/i18n/app/messages/zh-Hans.json'
import {
    REWARDS_ALL_STATES,
    REWARDS_CUTOVER_AIRDROP_ONLY,
    REWARDS_CUTOVER_MOST_CLAIMED,
    REWARDS_CUTOVER_MOST_UNCLAIMED,
    REWARDS_EXAMPLE,
    REWARDS_LEGACY,
    REWARDS_NEW_INVITER,
    REWARDS_PAYBACKS,
} from '../__fixtures__/rewards'
import {
    balanceExpiry,
    CIRCLE_CENTRE,
    CIRCLE_DOTS_PER_FRIEND,
    CIRCLE_MAX_FRIENDS,
    circleBounds,
    circleHiddenFriends,
    circleLayout,
    earnedFromFriendsUsd,
    earnedLastSeasonRow,
    friendEligibility,
    friendFacts,
    friendOfferProgress,
    friendRewardTotals,
    friendRingProgress,
    friendRowDisplay,
    friendSheetModel,
    friendStatusKey,
    paybackReceiptPath,
    previewInvitedFriends,
    rewardBadge,
    rewardExplainer,
    rewardHistoryRows,
    rewardReasonLabel,
    rewardsEmpty,
    rewardsOfferStopped,
    rewardsShowMoney,
    rewardsSpendUsd,
    rewardsWaitingUsd,
    sortInvitedFriends,
    spendBandKey,
    spendableUsd,
    unlockTiming,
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

    it('prints the three bands as whole phrases, each a floor and never a range to stay inside', () => {
        expect(Object.values(SpendBand).map((band) => catalog[spendBandKey(band)])).toEqual([
            'Spent under $100',
            'Spent $100 or more',
            'Spent $10,000 or more',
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

    it('takes the design.md colours: yellow on the way, blue pending, green available, grey expired, red refused', () => {
        const badge = (state: RewardDisplayState) => {
            const { status, key } = rewardBadge(state)
            return [status, catalog[key]]
        }
        expect(badge('LOCKED')).toEqual(['pending', 'On the way'])
        expect(badge('IN_REVIEW')).toEqual(['processing', 'Under review'])
        expect(badge('AVAILABLE')).toEqual(['completed', 'Available'])
        expect(badge('EXPIRING')).toEqual(['completed', 'Available'])
        expect(badge('EXPIRED')).toEqual(['neutral', 'Expired'])
        expect(badge('FORFEITED')).toEqual(['failed', 'Not approved'])
        expect(badge('SPENT')).toEqual(['neutral', 'Spent'])
    })

    it('reads "Partly spent" in the green of "Available" when part of a usable reward is spent', () => {
        const { status, key } = rewardBadge('AVAILABLE', true)
        expect([status, catalog[key]]).toEqual(['completed', 'Partly spent'])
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
    it('puts waiting rows first, then dated transactions (rewards by earnedAt, refused by closedAt, expired deductions)', () => {
        const rows = rewardHistoryRows(REWARDS_ALL_STATES.rewards, REWARDS_ALL_STATES.friends, [])
        expect(rows.map((row) => (row.kind === 'reward' ? [row.kind, row.state] : [row.kind, row.amountUsd]))).toEqual([
            ['reward', 'IN_REVIEW'],
            ['reward', 'LOCKED'],
            ['reward', 'FORFEITED'],
            ['reward', 'AVAILABLE'],
            ['expired', 10],
            ['reward', 'EXPIRED'],
        ])
        expect(rows.slice(0, 3).map((row) => row.id.slice(-3))).toEqual(['101', '103', '112'])
    })

    it('shows a refused reward as what was paid back from it, and as 0 when nothing was', () => {
        const refused = REWARDS_ALL_STATES.rewards.find((reward) => reward.state === 'FORFEITED')!
        const row = (spentUsd: number) =>
            rewardHistoryRows([{ ...refused, spentUsd }], REWARDS_ALL_STATES.friends, []).map((r) =>
                r.kind === 'reward' ? [r.amountUsd, r.refusedUsd, r.keptUsd] : null
            )
        expect(row(12)).toEqual([[12, 8, 12]])
        expect(row(0)).toEqual([[0, 20, 0]])
    })

    it('gives the moved lots no row of their own and attaches friend info for invite rewards', () => {
        const rows = rewardHistoryRows(REWARDS_LEGACY.rewards, REWARDS_LEGACY.friends, [])
        expect(rows).toEqual([
            {
                kind: 'reward',
                id: expect.any(String),
                reason: { key: 'reasonInvite', handle: 'sam' },
                friend: { handle: 'sam', avatarKey: null },
                state: 'AVAILABLE',
                amountUsd: 20,
                refusedUsd: 0,
                keptUsd: 0,
                partlySpent: false,
                expiresAt: '2027-03-09T12:00:00.000Z',
                at: '2026-12-08T12:00:00.000Z',
            },
        ])
    })

    it('emits an expired deduction only when unused balance remains, and sets partlySpent/expiresAt only while usable', () => {
        const [lot] = REWARDS_LEGACY.rewards
        const rewardRow = (over: Partial<typeof lot>) => {
            const rows = rewardHistoryRows([{ ...lot, ...over }], [], [])
            const r = rows.find((item) => item.kind === 'reward')!
            return r.kind === 'reward' ? [r.partlySpent, r.expiresAt, r.amountUsd] : null
        }
        const expiresAt = lot.expiresAt
        expect(rewardRow({})).toEqual([false, expiresAt, 20])
        expect(rewardRow({ spentUsd: 5 })).toEqual([true, expiresAt, 20])
        expect(rewardRow({ state: 'EXPIRING', spentUsd: 5 })).toEqual([true, expiresAt, 20])
        expect(rewardRow({ expiresAt: null })).toEqual([false, null, 20])
        // nothing left to spend: no expiry on the reward row
        expect(rewardRow({ state: 'SPENT', spentUsd: 20 })).toEqual([false, null, 20])
        expect(rewardRow({ state: 'EXPIRED', spentUsd: 5 })).toEqual([false, null, 20])
        expect(rewardRow({ state: 'LOCKED' })).toEqual([false, null, 20])

        // expired with $15 unused emits a -$15 expired deduction dated by closedAt ?? expiresAt
        const expiredWithUnused = rewardHistoryRows([{ ...lot, state: 'EXPIRED', spentUsd: 5 }], [], [])
        expect(expiredWithUnused.find((item) => item.kind === 'expired')).toEqual({
            kind: 'expired',
            id: `${lot.id}-expired`,
            amountUsd: 15,
            at: lot.expiresAt,
        })
        // expired with $0 unused emits no extra deduction row
        const expiredFullySpent = rewardHistoryRows([{ ...lot, state: 'EXPIRED', spentUsd: 20 }], [], [])
        expect(expiredFullySpent.find((item) => item.kind === 'expired')).toBeUndefined()
    })
})

describe('rewardHistoryRows with paybacks (TASK-25308)', () => {
    it('puts a payback on its way with the waiting rewards and a paid one by its date among rewards', () => {
        const rows = rewardHistoryRows(REWARDS_PAYBACKS.rewards, REWARDS_PAYBACKS.friends, REWARDS_PAYBACKS.paybacks)
        expect(
            rows.map((row) => (row.kind === 'expired' ? ['expired', row.amountUsd] : [row.kind, row.state]))
        ).toEqual([
            ['reward', 'IN_REVIEW'],
            ['payback', 'PENDING'],
            ['reward', 'AVAILABLE'],
            ['reward', 'AVAILABLE'],
            ['payback', 'PAID'],
            ['reward', 'SPENT'],
            ['reward', 'SPENT'],
        ])
    })

    it('keeps the payment id, kind, amount and date the receipt link and date grouping need', () => {
        const [pending] = rewardHistoryRows([], [], REWARDS_PAYBACKS.paybacks)
        expect(pending).toEqual({
            kind: 'payback',
            id: 'fixture-qr-avenia',
            paymentKind: 'QR_PAY',
            state: 'PENDING',
            amountUsd: 2.5,
            at: '2026-12-03T09:30:00.000Z',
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
    it('is true only with no reward, nobody invited, nothing to spend and nothing ever earned', () => {
        expect(rewardsEmpty(REWARDS_NEW_INVITER)).toBe(true)
        expect(rewardsEmpty(REWARDS_EXAMPLE)).toBe(false)
        expect(rewardsEmpty({ ...REWARDS_NEW_INVITER, rewards: REWARDS_EXAMPLE.rewards })).toBe(false)
        expect(rewardsEmpty({ ...REWARDS_NEW_INVITER, friends: REWARDS_EXAMPLE.friends })).toBe(false)
        // money not claimed yet, or earnings already claimed, is a balance card even with nobody invited
        expect(rewardsEmpty({ ...REWARDS_NEW_INVITER, legacyPendingUsd: 10 })).toBe(false)
        expect(rewardsEmpty({ ...REWARDS_NEW_INVITER, earnedSoFarUsd: 10 })).toBe(false)
        expect(rewardsEmpty(REWARDS_CUTOVER_AIRDROP_ONLY.before)).toBe(false)
    })
})

describe('rewardsSpendUsd', () => {
    it('adds the balance not moved yet to the balance, and counts a moved balance once', () => {
        const { before, after } = REWARDS_CUTOVER_MOST_UNCLAIMED
        expect(rewardsSpendUsd(before)).toBe(265.97)
        expect(rewardsSpendUsd(after)).toBe(265.97)
        expect(rewardsSpendUsd(REWARDS_EXAMPLE)).toBe(42.4)
        // an older api sends no legacyPendingUsd
        expect(rewardsSpendUsd({ balance: REWARDS_EXAMPLE.balance })).toBe(30)
    })

    it('floors like every spendable amount', () => {
        expect(
            rewardsSpendUsd({ balance: { ...REWARDS_EXAMPLE.balance, availableUsd: 1.005 }, legacyPendingUsd: 1 })
        ).toBe(2)
    })
})

describe('rewardsWaitingUsd, the dollars behind home\'s "rewards waiting" card', () => {
    const { before, after } = REWARDS_CUTOVER_MOST_UNCLAIMED
    it('reads the new balance for a user on the new screen, before and after their balance moved', () => {
        expect(rewardsWaitingUsd(before, true, 265.97)).toBe(265.97)
        // the old screen's pending reads 0 once the balance moved; the card still counts the money
        expect(rewardsWaitingUsd(after, true, 0)).toBe(265.97)
    })

    it('keeps the old pending for a user on the old screen, and until GET /rewards answers', () => {
        expect(rewardsWaitingUsd(before, false, 5)).toBe(5)
        expect(rewardsWaitingUsd(undefined, true, 5)).toBe(5)
        expect(rewardsWaitingUsd(undefined, false, undefined)).toBeUndefined()
    })
})

describe('earnedLastSeasonRow', () => {
    const [, referral, airdrop] = REWARDS_LEGACY.rewards
    type Lot = typeof referral
    const DAY_1 = '2027-01-10T12:00:00.000Z'
    const DAY_2 = '2027-01-21T12:00:00.000Z'
    const lot = (over: Partial<Lot>): Lot => ({ ...airdrop, expiresAt: DAY_1, ...over })
    /** the row as the user reads it: badge word, earned amount and the line under it */
    const view = (rewards: Lot[], earnedBeforeUsd = 0, legacyPendingUsd = 0) => {
        const r = earnedLastSeasonRow({ rewards, earnedBeforeUsd, legacyPendingUsd })
        return r && { badge: r.badge && `${r.badge.key}/${r.badge.status}`, amount: r.amountUsd, line: r.line }
    }

    it('all left: available, and the whole amount expires on its day', () => {
        expect(view([lot({ amountUsd: 50 })])).toEqual({
            badge: 'stateAvailable/completed',
            amount: 50,
            line: { key: 'left', amountUsd: 50, at: DAY_1 },
        })
    })

    it("Kush's case: $325.02 earned, $265.97 left, partly spent", () => {
        const r = earnedLastSeasonRow({
            rewards: [lot({ amountUsd: 265.97 })],
            earnedBeforeUsd: 59.05,
            legacyPendingUsd: 0,
        })
        expect(r).toEqual({
            amountUsd: 325.02,
            badge: { status: 'completed', key: 'statePartlySpent' },
            line: { key: 'left', amountUsd: 265.97, at: DAY_1 },
            breakdown: {
                paidOutBeforeUsd: 59.05,
                spentUsd: 0,
                expiredUsd: 0,
                leftUsd: 265.97,
                lastDays: [{ amountUsd: 265.97, at: DAY_1 }],
            },
        })
    })

    it('paid out before the move only: that counts as spent', () => {
        expect(view([lot({ amountUsd: 50 })], 30)?.badge).toBe('statePartlySpent/completed')
    })

    it('partly expired: some expired, nothing spent', () => {
        expect(view([lot({ amountUsd: 40 }), lot({ amountUsd: 10, state: 'EXPIRED' })])).toEqual({
            badge: 'statePartlyExpired/completed',
            amount: 50,
            line: { key: 'left', amountUsd: 40, at: DAY_1 },
        })
    })

    it('spent and expired with money left reads partly spent', () => {
        expect(view([lot({ amountUsd: 40, spentUsd: 5 }), lot({ amountUsd: 10, state: 'EXPIRED' })])?.badge).toBe(
            'statePartlySpent/completed'
        )
    })

    it('two expiry days: the line names the total left and the first day, with no "from"; the breakdown each day', () => {
        const r = earnedLastSeasonRow({
            rewards: [lot({ amountUsd: 15, expiresAt: DAY_2 }), lot({ amountUsd: 60 })],
            earnedBeforeUsd: 0,
        })
        expect(r?.badge?.key).toBe('stateAvailable')
        expect(r?.line).toEqual({ key: 'left', amountUsd: 75, at: DAY_1 })
        expect(r?.breakdown.leftUsd).toBe(75)
        expect(r?.breakdown.lastDays).toEqual([
            { amountUsd: 60, at: DAY_1 },
            { amountUsd: 15, at: DAY_2 },
        ])
    })

    it('expiring soon wins over partly spent, on this row only', () => {
        expect(view([lot({ amountUsd: 50, state: 'EXPIRING' })], 30)?.badge).toBe('stateExpiringSoon/pending')
        // a normal row in the EXPIRING state keeps "Available"
        expect(rewardBadge('EXPIRING').key).toBe('stateAvailable')
    })

    it('all spent: spent, and no line (the badge says it)', () => {
        expect(view([lot({ amountUsd: 50, state: 'SPENT', spentUsd: 50 })], 10)).toEqual({
            badge: 'stateSpent/neutral',
            amount: 60,
            line: null,
        })
    })

    it('all expired: expired, and no line', () => {
        expect(view([lot({ amountUsd: 50, state: 'EXPIRED' })])).toEqual({
            badge: 'stateExpired/neutral',
            amount: 50,
            line: null,
        })
    })

    it('spent and expired, nothing left: names what expired', () => {
        expect(
            view([lot({ amountUsd: 70, state: 'SPENT', spentUsd: 70 }), lot({ amountUsd: 50, state: 'EXPIRED' })])
        ).toEqual({
            badge: 'stateSpentAndExpired/neutral',
            amount: 120,
            line: { key: 'amountExpired', amountUsd: 50 },
        })
        // a lot that expired after part of it was spent is both
        const r = earnedLastSeasonRow({
            rewards: [lot({ amountUsd: 50, state: 'EXPIRED', spentUsd: 20 })],
            earnedBeforeUsd: 0,
        })
        expect(r?.badge?.key).toBe('stateSpentAndExpired')
        expect(r?.breakdown).toMatchObject({ spentUsd: 20, expiredUsd: 30, leftUsd: 0, lastDays: [] })
    })

    it('not moved yet: an old balance waits, so the line says it moves soon', () => {
        expect(view([], 35, 25)).toEqual({
            badge: 'stateNotMovedYet/processing',
            amount: 35,
            line: { key: 'amountMovesSoon', amountUsd: 25 },
        }) // before the move earnedBeforeUsd holds the waiting balance: only the rest was paid out
        expect(earnedLastSeasonRow({ rewards: [], earnedBeforeUsd: 35, legacyPendingUsd: 25 })?.breakdown).toEqual({
            paidOutBeforeUsd: 10,
            spentUsd: 0,
            expiredUsd: 0,
            leftUsd: 25,
            lastDays: [],
        })
    })

    it('nothing to move: a record with no badge and no line', () => {
        expect(view(REWARDS_EXAMPLE.rewards, 93.18)).toEqual({ badge: null, amount: 93.18, line: null })
    })

    it('folds the moved lots into what was earned before the cutover, as one amount', () => {
        // 10.78 earned before + the 8.40 and 4.00 lots
        expect(earnedLastSeasonRow(REWARDS_LEGACY)?.amountUsd).toBe(23.18)
        expect(earnedLastSeasonRow(REWARDS_CUTOVER_MOST_CLAIMED.after)?.amountUsd).toBe(816.75)
        expect(earnedLastSeasonRow(REWARDS_CUTOVER_AIRDROP_ONLY.after)?.amountUsd).toBe(10)
        // a refused lot counts only what was paid back from it
        expect(view([referral, lot({ amountUsd: 20, spentUsd: 5, state: 'FORFEITED' })])?.amount).toBe(13.4)
    })

    it('reads all of it left whatever the float sum (0.7 + 0.1)', () => {
        expect(view([lot({ amountUsd: 0.7 }), lot({ amountUsd: 0.1 })])).toEqual({
            badge: 'stateAvailable/completed',
            amount: 0.8,
            line: { key: 'left', amountUsd: 0.8, at: DAY_1 },
        })
    })

    it('is null when there is nothing to show', () => {
        expect(earnedLastSeasonRow(REWARDS_NEW_INVITER)).toBeNull()
        expect(view([], 0)).toBeNull()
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

    it('names the moved invite balance and the moved airdrop "Earned last season"', () => {
        expect(rewardReasonLabel({ reason: 'LEGACY_REFERRAL', friendId: null }, friends)).toEqual({
            key: 'earnedLastSeason',
        })
        expect(rewardReasonLabel({ reason: 'LEGACY_AIRDROP', friendId: null }, friends)).toEqual({
            key: 'earnedLastSeason',
        })
        expect(catalog.earnedLastSeason).toBe('Earned last season')
        expect(catalog.reasonLegacy).toBeUndefined()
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
        const rest = (messages as { referralRewards?: Record<string, unknown> }).referralRewards ?? {}
        const strings = JSON.stringify(rest).toLowerCase()
        expect(strings).not.toMatch(/instant|immediately|right away|point|inmediat|al instante|na hora|punto|ponto/)
    })

    it.each([
        ['en', en],
        ['es-419', es419],
        ['es-AR', esAR],
        ['pt-BR', ptBR],
        ['zh-Hans', zhHans],
    ])('%s has no en dash, em dash or arrow (handoff 6 dec)', (_locale, messages) => {
        const rest = (messages as { referralRewards?: Record<string, unknown> }).referralRewards ?? {}
        const strings = JSON.stringify(rest)
        expect(strings).not.toMatch(/[\u2013\u2014\u2192]/)
    })

    it.each([
        ['en', en],
        ['es-419', es419],
        ['es-AR', esAR],
        ['pt-BR', ptBR],
        ['zh-Hans', zhHans],
    ])(
        '%s uses warm On the way / Ready copy with zero locked or unlock words in rendered values',
        (_locale, messages) => {
            const rest = (messages as { referralRewards?: Record<string, unknown> }).referralRewards ?? {}
            // seasonRewardLife keeps the locked prod Season sheet wording ("Rewards unlock after ...")
            const values = Object.entries(rest)
                .filter(([key]) => key !== 'seasonRewardLife')
                .flatMap(([, v]) => (typeof v === 'string' ? [v] : Object.values(v as Record<string, string>)))
                .join('\n')
            expect(values).not.toMatch(/\b(locked|unlock\w*|bloquead\w*|desbloque\w*)\b|解锁|锁定/i)
        }
    )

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

describe('circleLayout', () => {
    const friend = (id: string, handle: string, invitedCount: number) => ({
        ...REWARDS_EXAMPLE.friends[0],
        id,
        handle,
        invitedCount,
    })
    const distance = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y)
    const centre = { x: CIRCLE_CENTRE, y: CIRCLE_CENTRE }

    it('draws nothing with no friends', () => {
        expect(circleLayout([])).toEqual([])
    })

    it('puts each friend on one ring round the centre, in api order, apart from each other', () => {
        const nodes = circleLayout([
            friend('a', 'sam', 0),
            friend('b', 'mia', 0),
            friend('c', 'tom', 0),
            friend('d', 'ben', 0),
        ])
        expect(nodes.map((n) => n.friend.handle)).toEqual(['sam', 'mia', 'tom', 'ben'])
        const radii = nodes.map((n) => distance(n, centre))
        for (const r of radii) expect(r).toBeCloseTo(radii[0], 1)
        // four friends sit at the corners of a square, as in the mock
        expect(distance(nodes[0], nodes[1])).toBeCloseTo(radii[0] * Math.SQRT2, 1)
        for (const n of nodes) expect([n.x, n.y].every((v) => v > 0 && v < 100)).toBe(true)
    })

    it('draws one blank circle per person a friend invited, outside the friend, up to the cap', () => {
        const [sam, tom, ben] = circleLayout([friend('a', 'sam', 2), friend('b', 'tom', 0), friend('c', 'ben', 250)])
        expect(sam.dots).toHaveLength(2)
        expect(tom.dots).toHaveLength(0)
        expect(ben.dots).toHaveLength(CIRCLE_DOTS_PER_FRIEND)
        for (const dot of [...sam.dots, ...ben.dots]) {
            expect(distance(dot, centre)).toBeGreaterThan(distance(sam, centre))
            expect(dot.x > 0 && dot.x < 100 && dot.y > 0 && dot.y < 100).toBe(true)
        }
    })

    it('draws the newest friends only, and counts the rest', () => {
        const friends = Array.from({ length: 1_000 }, (_, i) => friend(`inv-${i}`, `f${i}`, 3))
        expect(circleLayout(friends).map((n) => n.friend)).toEqual(friends.slice(0, CIRCLE_MAX_FRIENDS))
        expect(circleHiddenFriends(friends)).toBe(1_000 - CIRCLE_MAX_FRIENDS)
        expect(circleHiddenFriends(friends.slice(0, CIRCLE_MAX_FRIENDS))).toBe(0)
    })

    // Your circle sizes its card to what is drawn: few friends no longer sit in a full, mostly empty square
    describe('circleBounds', () => {
        const bounds = (count: number, invitedCount: number) =>
            circleBounds(circleLayout(Array.from({ length: count }, (_, i) => friend(`f${i}`, `f${i}`, invitedCount))))

        it('is a small part of the square for three friends who invited nobody', () => {
            const box = bounds(3, 0)
            expect(box.width).toBeLessThan(50)
            expect(box.height).toBeLessThan(50)
        })

        it('grows to hold ten friends and the people they invited, inside the square', () => {
            const box = bounds(10, 3)
            expect(box.width).toBeGreaterThan(80)
            expect(box.height).toBeGreaterThan(80)
            expect(box.x).toBeGreaterThanOrEqual(0)
            expect(box.y).toBeGreaterThanOrEqual(0)
            expect(box.x + box.width).toBeLessThanOrEqual(100)
            expect(box.y + box.height).toBeLessThanOrEqual(100)
        })

        it('holds the centre and every point drawn', () => {
            const nodes = circleLayout([friend('a', 'sam', 2), friend('b', 'tom', 0), friend('c', 'ben', 3)])
            const box = circleBounds(nodes)
            for (const p of [centre, ...nodes, ...nodes.flatMap((n) => n.dots)]) {
                expect(p.x).toBeGreaterThanOrEqual(box.x)
                expect(p.x).toBeLessThanOrEqual(box.x + box.width)
                expect(p.y).toBeGreaterThanOrEqual(box.y)
                expect(p.y).toBeLessThanOrEqual(box.y + box.height)
            }
        })

        it('keeps a width and a height with one friend or none, which draw a line or a point', () => {
            expect(bounds(1, 0)).toMatchObject({ width: 1, height: 28 })
            expect(bounds(0, 0)).toEqual({ x: 50, y: 50, width: 1, height: 1 })
        })
    })
})

describe('earnedFromFriendsUsd', () => {
    it('sums the friend rewards that unlocked, as the friend sheet counts Earned', () => {
        // ben 20 + 1000 + 10 + 20, mia's spent 20; locked, in review and the bug bounty stay out
        expect(earnedFromFriendsUsd(REWARDS_EXAMPLE.rewards)).toBe(1070)
        const perFriend = REWARDS_EXAMPLE.friends.reduce(
            (total, f) => total + friendRewardTotals(f.id, REWARDS_EXAMPLE.rewards).earnedUsd,
            0
        )
        expect(earnedFromFriendsUsd(REWARDS_EXAMPLE.rewards)).toBe(perFriend)
    })

    it('keeps one season when asked', () => {
        const rewards = REWARDS_EXAMPLE.rewards.map((r, i) => (i === 4 ? { ...r, seasonId: 'season-0' } : r))
        expect(earnedFromFriendsUsd(rewards, 'season-1')).toBe(1050)
        expect(earnedFromFriendsUsd(rewards, 'season-9')).toBe(0)
    })
})

describe('friend progress ring', () => {
    const next = { spendUsd: 250, inviterRewardUsd: 10, progress: 0.5 }

    it('draws the ring only for a next step with progress, and never without money or offer', () => {
        expect(friendRingProgress({ nextStep: next }, true, false)).toBe(0.5)
        expect(friendRingProgress({ nextStep: null }, true, false)).toBe(0)
        expect(friendRingProgress({ nextStep: next }, true, true)).toBe(0)
        expect(friendRingProgress({ nextStep: next }, false, false)).toBe(0)
    })
})

// decision D2: the user never knew a second programme, so no string of the card, the earned row or the history names one
describe('the copy of the balance card, the earned row and the history', () => {
    const KEYS = [
        'toSpend',
        'expires',
        'earnedSoFar',
        'earnedLastSeason',
        'lastSeason',
        'statePartlySpent',
        'stateExpiringSoon',
        'statePartlyExpired',
        'stateSpentAndExpired',
        'stateNotMovedYet',
        'amountLeft',
        'expiresOn',
        'amountExpired',
        'amountMovesSoon',
        'lastSeasonPaidOutBefore',
        'lastSeasonSpentSince',
        'lastSeasonLeft',
        'lastSeasonLastDay',
        'lastSeasonLastDayOn',
    ] as const
    const NAMES_AN_OLD_PROGRAMME =
        /\b(old|legacy|previous|former|program\w*|antig\w+|anterior\w*|viej\w+|velh\w+|legad\w+|pr[eé]vi\w+)\b/i
    const locales = {
        en: en.referralRewards,
        'es-419': es419.referralRewards,
        // es-AR holds only its voseo overrides over es-419
        'es-AR': { ...es419.referralRewards, ...esAR.referralRewards },
        'pt-BR': ptBR.referralRewards,
    } as Record<string, Record<string, unknown>>

    it.each(Object.keys(locales))('%s has every key and names no old programme', (locale) => {
        for (const key of KEYS) {
            expect(locales[locale][key]).toEqual(expect.any(String))
            expect(locales[locale][key]).not.toMatch(NAMES_AN_OLD_PROGRAMME)
        }
    })

    it('the last season row says no "from" in any locale', () => {
        for (const copy of Object.values(locales)) {
            for (const key of ['amountLeft', 'expiresOn'])
                expect(String(copy[key])).not.toMatch(/\b(from|desde|a partir de)\b/i)
        }
    })

    it('no locale keeps the sentence the card had before', () => {
        for (const copy of Object.values(locales)) {
            // the two expiry lines are one select message; neither is a sentence with a period any more
            expect(String(copy.expires)).not.toContain('.')
            expect(String(copy.toSpend)).not.toMatch(/[.!]$/)
        }
    })

    it('home says "Open Rewards", on every platform and in every locale', () => {
        type Card = { description: string }
        const carousels = [en, es419, ptBR, esAR].map(
            (m) => m.home.carousel as unknown as { rewards: Card; iosCopy: { rewards: Card } }
        )
        for (const carousel of carousels) {
            expect(carousel.rewards.description).toMatch(/Rewards|Recompensas/)
            expect(carousel.iosCopy.rewards.description).toMatch(/Rewards|Recompensas/)
        }
    })
})

describe('rewards v3 ux clarity helpers', () => {
    // local wall-clock dates so tests are deterministic in every timezone (including UTC-3 / UTC-6 / UTC+5:30)
    const localIso = (year: number, month: number, day: number, hour: number) =>
        new Date(year, month - 1, day, hour, 0, 0).toISOString()
    const NOW = new Date(2026, 11, 15, 22, 0, 0).getTime()

    it('friendEligibility uses api eligibility when present and returns null when omitted without nextStep/allStepsDone', () => {
        expect(friendEligibility({ eligibility: 'UNSUPPORTED_REGION', nextStep: null, allStepsDone: false })).toBe(
            'UNSUPPORTED_REGION'
        )
        expect(
            friendEligibility({
                nextStep: { spendUsd: 100, inviterRewardUsd: 20, progress: 0 },
                allStepsDone: false,
            })
        ).toBe('ELIGIBLE')
        expect(friendEligibility({ nextStep: null, allStepsDone: true })).toBe('ALL_STEPS_DONE')
        expect(friendEligibility({ nextStep: null, allStepsDone: false })).toBeNull()
    })

    it('unlockTiming compares local calendar days for tomorrow, later day, and same-day/past as soon', () => {
        // 3 hours later across local midnight is still tomorrow in the viewer's timezone
        expect(unlockTiming(localIso(2026, 12, 16, 1), NOW)).toEqual({ kind: 'tomorrow' })
        const laterDay = localIso(2026, 12, 19, 9)
        expect(unlockTiming(laterDay, NOW)).toEqual({ kind: 'day', at: laterDay })
        expect(unlockTiming(localIso(2026, 12, 15, 23), NOW)).toEqual({ kind: 'soon' })
        expect(unlockTiming(localIso(2026, 12, 14, 9), NOW)).toEqual({ kind: 'soon' })
        expect(unlockTiming(null, NOW)).toEqual({ kind: 'soon' })
    })

    it('previewInvitedFriends hides PRE_SEASON_PASSED when other friends exist and falls back when all are pre-season', () => {
        const [sam, , tom] = REWARDS_EXAMPLE.friends
        const preSeason = {
            ...tom,
            id: 'pre',
            handle: 'maria_b',
            nextStep: null,
            eligibility: 'PRE_SEASON_PASSED' as const,
        }
        const preSeason2 = {
            ...tom,
            id: 'pre2',
            handle: 'juan_b',
            nextStep: null,
            eligibility: 'PRE_SEASON_PASSED' as const,
        }
        expect(previewInvitedFriends([preSeason, sam, tom]).map((f) => f.handle)).toEqual(['sam', 'tom'])
        expect(previewInvitedFriends([preSeason, preSeason2]).map((f) => f.handle)).toEqual(['maria_b', 'juan_b'])
    })

    it('friendRewardTotals scopes to a single season when seasonId is passed', () => {
        const ben = REWARDS_EXAMPLE.friends[3]
        const mixed = [
            { ...REWARDS_EXAMPLE.rewards[4], friendId: ben.id, seasonId: 'season-1', amountUsd: 20 },
            { ...REWARDS_EXAMPLE.rewards[7], friendId: ben.id, seasonId: 'season-0', amountUsd: 50 },
        ]
        expect(friendRewardTotals(ben.id, mixed).earnedUsd).toBe(70)
        expect(friendRewardTotals(ben.id, mixed, 'season-1').earnedUsd).toBe(20)
    })

    it('sortInvitedFriends puts locked/pendingSteps/in-review first, then progressing, eligible, done, ineligible', () => {
        const [sam, mia, tom, ben] = REWARDS_EXAMPLE.friends
        const elena = {
            ...tom,
            id: 'elena',
            handle: 'elena',
            status: 'ACTIVE' as const,
            nextStep: { spendUsd: 250, inviterRewardUsd: 10, progress: 0 },
            pendingSteps: [{ spendUsd: 100, inviterRewardUsd: 20 }],
            eligibility: 'ELIGIBLE' as const,
        }
        const tomas = {
            ...tom,
            id: 'tomas',
            handle: 'tomas',
            status: 'ACTIVE' as const,
            nextStep: { spendUsd: 100, inviterRewardUsd: 20, progress: 0.7 },
        }
        const lucia = {
            ...tom,
            id: 'lucia',
            handle: 'lucia',
            status: 'ACTIVE' as const,
            nextStep: { spendUsd: 100, inviterRewardUsd: 20, progress: 0.3 },
        }
        const eligibleNoNext = {
            ...tom,
            id: 'pablo',
            handle: 'pablo',
            status: 'ACTIVE' as const,
            nextStep: null,
            allStepsDone: false,
            eligibility: 'ELIGIBLE' as const,
        }
        const maria = {
            ...tom,
            id: 'maria',
            handle: 'maria',
            status: 'ACTIVE' as const,
            nextStep: null,
            allStepsDone: false,
            eligibility: 'PRE_SEASON_PASSED' as const,
        }
        const sorted = sortInvitedFriends(
            [maria, ben, eligibleNoNext, tom, lucia, tomas, elena, sam, mia],
            REWARDS_EXAMPLE.rewards,
            'season-1'
        )
        expect(sorted.map((f) => f.handle)).toEqual([
            'elena',
            'sam',
            'mia',
            'tomas',
            'lucia',
            'pablo',
            'tom',
            'ben',
            'maria',
        ])
    })

    it('friendRowDisplay leads with waiting or earned amounts and falls back to spend band or activity', () => {
        const [sam, mia, tom, ben] = REWARDS_EXAMPLE.friends
        expect(friendRowDisplay(sam, { earnedUsd: 0, onTheWayUsd: 20, inReviewUsd: 0 }, true, false)).toEqual({
            key: 'friendAmountOnTheWay',
            amountUsd: 20,
        })
        // pre-sweep pendingSteps leads with the highest target reached
        expect(
            friendRowDisplay(
                {
                    ...tom,
                    status: 'ACTIVE',
                    spendBand: 'FROM_100_TO_10K',
                    nextStep: null,
                    eligibility: 'ELIGIBLE',
                    pendingSteps: [
                        { spendUsd: 100, inviterRewardUsd: 20 },
                        { spendUsd: 250, inviterRewardUsd: 10 },
                    ],
                },
                { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 },
                true,
                false
            )
        ).toEqual({ key: 'friendTargetReached', spendUsd: 250 })
        expect(
            friendRowDisplay(
                {
                    ...tom,
                    status: 'ACTIVE',
                    spendBand: 'FROM_100_TO_10K',
                    nextStep: null,
                    eligibility: 'ELIGIBLE',
                    pendingSteps: [{ spendUsd: 100, inviterRewardUsd: 20 }],
                },
                { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 },
                true,
                false
            )
        ).toEqual({ key: 'friendTargetReached', spendUsd: 100 })
        // ELIGIBLE with nextStep: null never reads "Not eligible this season"
        expect(
            friendRowDisplay(
                {
                    ...tom,
                    status: 'ACTIVE',
                    spendBand: 'UNDER_100',
                    nextStep: null,
                    allStepsDone: false,
                    eligibility: 'ELIGIBLE',
                },
                { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 },
                true,
                false
            )
        ).toEqual({ key: 'spendUnder100' })
        // in review with amount leads with "$20 under review"; with $0 falls back to Under review
        expect(friendRowDisplay(mia, { earnedUsd: 20, onTheWayUsd: 0, inReviewUsd: 20 }, true, false)).toEqual({
            key: 'friendAmountUnderReview',
            amountUsd: 20,
        })
        expect(friendRowDisplay(mia, { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 }, true, false)).toEqual({
            key: 'stateInReview',
        })
        expect(
            friendRowDisplay(
                {
                    ...tom,
                    status: 'ACTIVE',
                    spendBand: 'UNDER_100',
                    nextStep: { spendUsd: 100, inviterRewardUsd: 20, progress: 0.7 },
                },
                { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 },
                true,
                false
            )
        ).toEqual({ key: 'spendUnder100' })
        expect(friendRowDisplay(tom, { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 }, true, false)).toEqual({
            key: 'statusSignedUp',
        })
        // all steps done with earned amount leads with "$30 earned"; with $0 falls back to All steps done
        expect(friendRowDisplay(ben, { earnedUsd: 30, onTheWayUsd: 0, inReviewUsd: 0 }, true, false)).toEqual({
            key: 'friendAmountEarned',
            amountUsd: 30,
        })
        expect(friendRowDisplay(ben, { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 }, true, false)).toEqual({
            key: 'friendAllStepsDone',
        })
        expect(
            friendRowDisplay(
                {
                    ...tom,
                    status: 'ACTIVE',
                    spendBand: 'FROM_10K',
                    nextStep: null,
                    allStepsDone: false,
                    eligibility: 'ELIGIBLE',
                },
                { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 },
                true,
                false
            )
        ).toEqual({ key: 'spend10kPlus' })
        expect(
            friendRowDisplay(
                { ...tom, status: 'ACTIVE', nextStep: null, allStepsDone: false, eligibility: 'PRE_SEASON_PASSED' },
                { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 },
                true,
                false
            )
        ).toEqual({ key: 'friendNotEligibleThisSeason' })
        // older API omitting eligibility and pendingSteps falls back to spend band instead of "Not eligible"
        expect(
            friendRowDisplay(
                {
                    ...tom,
                    status: 'ACTIVE',
                    spendBand: 'FROM_100_TO_10K',
                    nextStep: null,
                    allStepsDone: false,
                    eligibility: undefined,
                    pendingSteps: undefined,
                },
                { earnedUsd: 0, onTheWayUsd: 0, inReviewUsd: 0 },
                true,
                false
            )
        ).toEqual({ key: 'spend100To10k' })
        // money off or offer stopped falls back to the activity line
        expect(friendRowDisplay(sam, { earnedUsd: 0, onTheWayUsd: 20, inReviewUsd: 0 }, false, false)).toEqual({
            key: 'statusActive',
        })
        expect(friendRowDisplay(sam, { earnedUsd: 0, onTheWayUsd: 20, inReviewUsd: 0 }, true, true)).toEqual({
            key: 'statusActive',
        })
    })

    it('friendSheetModel uses api-backed pendingSteps, hides total until all rewards are ready, and sets headerLineKey', () => {
        const [, , tom, ben] = REWARDS_EXAMPLE.friends
        const season = REWARDS_EXAMPLE.season!
        // re-earned first step after partial low-spend forfeit ($10 remaining while $250 is still nextStep)
        // must not mislabel the $10 reward as the $250 milestone
        const forfeitedAndReEarned = [
            {
                ...REWARDS_EXAMPLE.rewards[4],
                id: 'forfeited-step-1',
                friendId: tom.id,
                seasonId: season.id,
                state: RewardDisplayState.FORFEITED,
                amountUsd: 20,
                spentUsd: 10,
            },
            {
                ...REWARDS_EXAMPLE.rewards[4],
                id: 're-earned-step-1',
                friendId: tom.id,
                seasonId: season.id,
                state: RewardDisplayState.AVAILABLE,
                amountUsd: 10,
                spentUsd: 0,
            },
        ]
        const reEarnedModel = friendSheetModel(
            {
                ...tom,
                status: 'ACTIVE',
                spendBand: 'FROM_100_TO_10K',
                nextStep: { spendUsd: 250, inviterRewardUsd: 10, progress: 0 },
            },
            forfeitedAndReEarned,
            season,
            true,
            false
        )
        expect(reEarnedModel.rewardRows).toHaveLength(1)
        expect(reEarnedModel.rewardRows[0]).toMatchObject({ amountUsd: 10, stepSpendUsd: null })

        // $0 signed-up friend: next $100, hides $250 until $100 is reached, share offer CTA enabled
        const signedUp = friendSheetModel(tom, [], season, true, false)
        expect(signedUp.headerLineKey).toBe('statusSignedUp')
        expect(signedUp.nextStep?.spendUsd).toBe(100)
        expect(signedUp.thenStep).toBeNull()
        expect(signedUp.showShareOffer).toBe(true)
        expect(signedUp.pendingSteps).toEqual([])
        expect(signedUp.ineligible).toBeNull()
        // no $10 offer to share where the sharer's country may not see it
        expect(friendSheetModel(tom, [], season, true, false, false)).toMatchObject({
            showShareOffer: false,
            thenStep: null,
        })

        // spending toward $100 (state 2): keeps showShareOffer true and headerLineKey spendUnder100
        const spendingUnder100 = friendSheetModel(
            {
                ...tom,
                status: 'ACTIVE',
                spendBand: 'UNDER_100',
                nextStep: { spendUsd: 100, inviterRewardUsd: 20, progress: 0.6 },
            },
            [],
            season,
            true,
            false
        )
        expect(spendingUnder100.headerLineKey).toBe('spendUnder100')
        expect(spendingUnder100.showShareOffer).toBe(true)

        // pre-season $150 baseline friend: already spent >$100 before season started, now progressing toward $250
        // with NO pendingSteps -> must NOT invent a fake $100 locked step
        const preSeasonBaseline = friendSheetModel(
            {
                ...tom,
                status: 'ACTIVE',
                spendBand: 'FROM_100_TO_10K',
                nextStep: { spendUsd: 250, inviterRewardUsd: 10, progress: 0.3 },
                eligibility: 'ELIGIBLE',
            },
            [],
            season,
            true,
            false
        )
        expect(preSeasonBaseline.headerLineKey).toBe('spend100To10k')
        expect(preSeasonBaseline.pendingSteps).toEqual([])
        expect(preSeasonBaseline.nextStep?.spendUsd).toBe(250)
        expect(preSeasonBaseline.showShareOffer).toBe(false)

        // pre-sweep: api reports crossed $100 step before daily sweep creates reward row
        const preSweep = friendSheetModel(
            {
                ...tom,
                status: 'ACTIVE',
                spendBand: 'FROM_100_TO_10K',
                nextStep: { spendUsd: 250, inviterRewardUsd: 10, progress: 0 },
                pendingSteps: [{ spendUsd: 100, inviterRewardUsd: 20 }],
                eligibility: 'ELIGIBLE',
            },
            [],
            season,
            true,
            false
        )
        expect(preSweep.pendingSteps).toEqual([{ spendUsd: 100, inviterRewardUsd: 20 }])
        expect(preSweep.showShareOffer).toBe(false)

        // pre-sweep: crossed $250+ before daily sweep (both steps pending, nextStep null, eligibility ELIGIBLE)
        const preSweepAllSteps = friendSheetModel(
            {
                ...tom,
                status: 'ACTIVE',
                spendBand: 'FROM_100_TO_10K',
                nextStep: null,
                pendingSteps: [
                    { spendUsd: 100, inviterRewardUsd: 20 },
                    { spendUsd: 250, inviterRewardUsd: 10 },
                ],
                allStepsDone: false,
                eligibility: 'ELIGIBLE',
            },
            [],
            season,
            true,
            false
        )
        expect(preSweepAllSteps.pendingSteps).toEqual([
            { spendUsd: 100, inviterRewardUsd: 20 },
            { spendUsd: 250, inviterRewardUsd: 10 },
        ])
        expect(preSweepAllSteps.ineligible).toBeNull()
        expect(preSweepAllSteps.hasCard).toBe(true)

        // state 6b: all steps done with $10 still On the way hides the earned total row
        const doneStillLocked = friendSheetModel(
            { ...ben, allStepsDone: true, eligibility: 'ALL_STEPS_DONE' },
            [
                { ...REWARDS_EXAMPLE.rewards[4], friendId: ben.id, amountUsd: 20, state: 'SPENT' },
                { ...REWARDS_EXAMPLE.rewards[2], friendId: ben.id, amountUsd: 10, state: 'LOCKED' },
            ],
            season,
            true,
            false
        )
        expect(doneStillLocked.headerLineKey).toBe('friendAllStepsDone')
        expect(doneStillLocked.earnedSummaryUsd).toBe(0)
        expect(doneStillLocked.rewardRows).toHaveLength(2)

        // pre-season passed renders its callout and hides headerLineKey; other ineligible reasons keep headerLineKey
        const preSeason = friendSheetModel(
            { ...tom, nextStep: null, allStepsDone: false, eligibility: 'PRE_SEASON_PASSED' },
            [],
            season,
            true,
            false
        )
        expect(preSeason.headerLineKey).toBeNull()
        expect(preSeason.hasCard).toBe(false)
        expect(preSeason.ineligible).toBe('PRE_SEASON_PASSED')
        expect(preSeason.showShareOffer).toBe(false)

        for (const eligibility of [
            'UNSUPPORTED_REGION',
            'PAID_FRIEND_LIMIT',
            'SPEND_WINDOW_CLOSED',
            'NOT_ELIGIBLE',
        ] as const) {
            const other = friendSheetModel(
                { ...tom, nextStep: null, allStepsDone: false, eligibility },
                [],
                season,
                true,
                false
            )
            expect(other.headerLineKey).toBe('friendNotEligibleThisSeason')
            expect(other.ineligible).toBeNull()
        }

        // money off / offer stopped hides headerLineKey (no bare "Active")
        expect(friendSheetModel(ben, [], season, false, false).headerLineKey).toBeNull()
        expect(friendSheetModel(ben, [], season, true, true).headerLineKey).toBeNull()
    })

    it('friendOfferProgress computes remaining, clamped percent, and locked unlock timing', () => {
        expect(
            friendOfferProgress(
                {
                    inviterHandle: 'kush',
                    spentUsd: 64,
                    targetUsd: 100,
                    rewardUsd: 10,
                    spendEndDate: '2027-02-06',
                    state: 'IN_PROGRESS',
                    unlocksAt: null,
                },
                NOW
            )
        ).toEqual({ spentUsd: 64, targetUsd: 100, remainingUsd: 36, percent: 64, timing: null })

        expect(
            friendOfferProgress(
                {
                    inviterHandle: 'kush',
                    spentUsd: 100,
                    targetUsd: 100,
                    rewardUsd: 10,
                    spendEndDate: '2027-02-06',
                    state: 'LOCKED',
                    unlocksAt: localIso(2026, 12, 16, 1),
                },
                NOW
            )
        ).toEqual({ spentUsd: 100, targetUsd: 100, remainingUsd: 0, percent: 100, timing: { kind: 'tomorrow' } })
    })
})
