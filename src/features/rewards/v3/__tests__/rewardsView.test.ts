import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { InvitedFriendStatus, RewardDisplayState, RewardReason, SpendBand } from '@/constants/api-enums.generated'
import en from '@/i18n/app/messages/en.json'
import es419 from '@/i18n/app/messages/es-419.json'
import esAR from '@/i18n/app/messages/es-AR.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import { REWARDS_EXAMPLE } from '../__fixtures__/rewards'
import {
    balanceLine,
    friendFacts,
    friendInReviewUsd,
    friendRowBody,
    friendStatusKey,
    friendTrailing,
    rewardReasonLabel,
    rewardStateLabel,
    rewardsOfferStopped,
    rewardsShowMoney,
    spendBandKey,
    spendableUsd,
} from '../rewardsView'

const catalog = en.referralRewards as Record<string, unknown>
const EXPIRY = '2027-03-05T12:00:00.000Z'

describe('balanceLine', () => {
    it('says what is on the way, what is under review and what expires first, in that order', () => {
        expect(balanceLine(REWARDS_EXAMPLE.balance)).toEqual([
            { key: 'onTheWay', amountUsd: 30 },
            { key: 'inReview', amountUsd: 20 },
            { key: 'expires', amountUsd: 20, at: EXPIRY },
        ])
    })

    it('is empty for a new inviter', () => {
        expect(balanceLine({ availableUsd: 0, lockedUsd: 0, inReviewUsd: 0, nextExpiry: null })).toEqual([])
    })

    it('leaves out each part that is zero or missing', () => {
        expect(balanceLine({ availableUsd: 5, lockedUsd: 0, inReviewUsd: 20, nextExpiry: null })).toEqual([
            { key: 'inReview', amountUsd: 20 },
        ])
        expect(
            balanceLine({
                availableUsd: 5,
                lockedUsd: 10,
                inReviewUsd: 0,
                nextExpiry: { amountUsd: 0, expiresAt: EXPIRY },
            })
        ).toEqual([{ key: 'onTheWay', amountUsd: 10 }])
    })

    it('floors its amounts like the balance, so an expiry never reads more than "You have"', () => {
        expect(
            balanceLine({
                availableUsd: 19.999,
                lockedUsd: 24.9995,
                inReviewUsd: 1.0095,
                nextExpiry: { amountUsd: 19.999, expiresAt: EXPIRY },
            })
        ).toEqual([
            { key: 'onTheWay', amountUsd: 24.99 },
            { key: 'inReview', amountUsd: 1 },
            { key: 'expires', amountUsd: spendableUsd(19.999), at: EXPIRY },
        ])
        expect(spendableUsd(19.999)).toBe(19.99)
    })

    it('names only keys the catalog has', () => {
        for (const part of balanceLine(REWARDS_EXAMPLE.balance)) expect(catalog[part.key]).toEqual(expect.any(String))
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
            '$100–$10k',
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

describe('friendRowBody', () => {
    it.each(Object.values(InvitedFriendStatus))('%s keeps its next step only where it may show', (status) => {
        const nextStep = { spendUsd: 250, inviterRewardUsd: 10 }
        expect(friendRowBody({ status, nextStep }, true)).toEqual({ statusKey: friendStatusKey(status), nextStep })
        expect(friendRowBody({ status, nextStep }, false).nextStep).toBeNull()
        expect(friendRowBody({ status, nextStep: null }, true).nextStep).toBeNull()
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

describe('friendTrailing', () => {
    it('shows "Under review" only on rows whose friend has a Reward in review', () => {
        expect(
            REWARDS_EXAMPLE.friends.filter((friend) => friendTrailing(friend) === 'underReview').map((f) => f.handle)
        ).toEqual(['mia'])
        expect(friendTrailing({ inReview: false })).toBe('earned')
    })
})

describe('friendInReviewUsd', () => {
    it('adds up only the IN_REVIEW Rewards from that friend', () => {
        const mia = REWARDS_EXAMPLE.friends[1]
        expect(friendInReviewUsd(mia.id, REWARDS_EXAMPLE.rewards)).toBe(20)
        expect(friendInReviewUsd(REWARDS_EXAMPLE.friends[0].id, REWARDS_EXAMPLE.rewards)).toBe(0)
    })

    it('floors like the balance line, so the sheet and the balance agree on the same amount', () => {
        const held = { ...REWARDS_EXAMPLE.rewards[0], amountUsd: 1.0095 }
        expect(friendInReviewUsd(held.friendId!, [held])).toBe(spendableUsd(1.0095))
        expect(friendInReviewUsd(held.friendId!, [held])).toBe(1)
    })
})

describe('rewardStateLabel', () => {
    it.each(Object.values(RewardDisplayState))('%s has a label the catalog holds', (state) => {
        for (const expiresAt of [null, EXPIRY]) {
            const label = rewardStateLabel({ state, expiresAt })
            expect(catalog[label.key]).toEqual(expect.any(String))
        }
    })

    it('dates only what the user can act on: the expiry of a spendable Reward', () => {
        expect(rewardStateLabel({ state: 'AVAILABLE', expiresAt: EXPIRY })).toEqual({
            key: 'stateAvailableUntil',
            at: EXPIRY,
        })
        expect(rewardStateLabel({ state: 'EXPIRING', expiresAt: EXPIRY })).toEqual({ key: 'stateExpiring', at: EXPIRY })
        expect(rewardStateLabel({ state: 'LOCKED', expiresAt: null })).toEqual({ key: 'stateLocked' })
        expect(rewardStateLabel({ state: 'IN_REVIEW', expiresAt: null })).toEqual({ key: 'underReview' })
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
        const strings = JSON.stringify((messages as { referralRewards?: unknown }).referralRewards ?? {}).toLowerCase()
        expect(strings).not.toMatch(/instant|immediately|right away|point|inmediat|al instante|na hora|punto|ponto/)
    })

    it('says rewards arrive after review', () => {
        expect(catalog.afterReview).toBe('Rewards arrive after review.')
    })
})

describe('REWARDS_EXAMPLE', () => {
    it('is the example the api contract publishes', () => {
        const spec = JSON.parse(readFileSync(join(process.cwd(), 'src/types/api.openapi.json'), 'utf8'))
        expect(REWARDS_EXAMPLE).toEqual(spec.paths['/rewards'].get.responses['200'].content['application/json'].example)
    })
})
