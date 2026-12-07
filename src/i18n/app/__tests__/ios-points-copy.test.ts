/**
 * ios never ties earning (points, rewards, money) to invites, friends or a
 * shared link (konrad, 26 nov 2026, TASK-25403; app store guideline 3.1.5 (v)).
 * the check reads what ios renders: every string, with each iosCopy override
 * laid over the base string it replaces, as useAppTranslations resolves it.
 */
import type { AppLocale } from '../config'
import { loadMessages } from '../messages'
import en from '../messages/en.json'
import es419 from '../messages/es-419.json'
import ptBR from '../messages/pt-BR.json'

type Node = { [key: string]: Node | string }

const LOCALES: AppLocale[] = ['en', 'es-419', 'es-AR', 'pt-BR']

const POINTS = /\b(points?|puntos?|pontos?)\b/i
const EARNING = /\b(points?|puntos?|pontos?|earn\w*|gan\w*|rewards?|recompensas?|cashback)\b|\$/i
const INVITES = new RegExp(
    [
        'invit',
        'convid',
        'convit',
        'friend',
        'amig',
        'referr',
        'referid',
        'indica',
        'brought',
        'trajiste',
        'trouxe',
        'your (invite )?link',
        'tu enlace',
        'seu link',
        'share (your|my) ',
    ].join('|'),
    'i'
)
const DOLLARS = /\$|\b(usd|dollars?|d[oó]lar(es)?)\b/i

/** strings that match the patterns without tying earning to invites, each with its reason */
const ALLOWED = new Map<string, string>([
    ['badges.emptyDescription', 'earning badges, not points or money'],
    [
        'referralRewards.legacyEarned',
        'dollar line the rewards screen shows only off ios (rewardsShowMoney, TASK-25297)',
    ],
    [
        'referralRewards.offerHeadline',
        'the empty rewards card shows the offer only off ios (showsOffer needs rewardsShowMoney); ios reads offerNone',
    ],
])

const tiesEarningToInvites = (text: string) => EARNING.test(text) && INVITES.test(text)
const pointsAsDollars = (text: string) => POINTS.test(text) && DOLLARS.test(text)

/** the catalog ios renders: each iosCopy block laid over its own namespace */
const resolveIos = (node: Node): Node => {
    const out: Node = {}
    for (const [key, value] of Object.entries(node)) {
        if (key !== 'iosCopy') out[key] = typeof value === 'string' ? value : resolveIos(value)
    }
    const overlay = (target: Node, overrides: Node) => {
        for (const [key, value] of Object.entries(overrides)) {
            if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
            const current = target[key]
            if (typeof value !== 'string' && current && typeof current !== 'string') overlay(current, value)
            else target[key] = value
        }
    }
    if (node.iosCopy && typeof node.iosCopy !== 'string') overlay(out, resolveIos(node.iosCopy))
    return out
}

const leaves = (node: Node, path = ''): Array<[string, string]> =>
    Object.entries(node).flatMap(([key, value]) => {
        const at = path ? `${path}.${key}` : key
        return typeof value === 'string' ? [[at, value] as [string, string]] : leaves(value, at)
    })

const iosStrings = async (locale: AppLocale) =>
    leaves(resolveIos((await loadMessages(locale)) as unknown as Node)).filter(([path]) => !ALLOWED.has(path))

describe('the checks catch the strings this rule removed', () => {
    it.each([
        'Send your invite link to start earning more points',
        'Envie seu link de convite para começar a ganhar mais pontos',
        'Envía tu enlace de invitación para empezar a ganar más puntos',
        'Earn points every time someone you brought pays',
        'Share your link. Every time a friend you brought makes a payment, you earn points.',
        'You earned ${amount}! Invite friends to earn even more.',
        'Invite friends to earn even more.',
        'Invite friends & earn',
        'Invitá amigos y ganá',
        'Convide amigos e ganhe',
    ])('flags "%s"', (text) => {
        expect(tiesEarningToInvites(text)).toBe(true)
    })

    it('flags points next to dollars', () => {
        expect(pointsAsDollars('Earn 100 points, worth $1')).toBe(true)
        expect(pointsAsDollars('Ganá 100 puntos, o sea 1 dólar')).toBe(true)
    })

    it('passes the reworded strings', () => {
        expect(tiesEarningToInvites('You get points for doing cool things on Peanut.')).toBe(false)
        expect(tiesEarningToInvites('Send your invite link so friends can join.')).toBe(false)
    })
})

describe('what ios renders', () => {
    it.each(LOCALES)('%s ties no earning to invites or friends', async (locale) => {
        const strings = await iosStrings(locale)
        expect(strings.length).toBeGreaterThan(1000)
        expect(strings.filter(([, text]) => tiesEarningToInvites(text))).toEqual([])
    })

    it.each(LOCALES)('%s never puts points next to dollars', async (locale) => {
        const strings = await iosStrings(locale)
        expect(strings.filter(([, text]) => pointsAsDollars(text))).toEqual([])
    })

    it('reads the ios override, not the base string, where one exists', async () => {
        const strings = new Map(await iosStrings('en'))
        expect(strings.get('rewards.earnWhenFriendsUse')).toBe('You get points for doing cool things on Peanut.')
        expect(strings.has('rewards.iosCopy.earnWhenFriendsUse')).toBe(false)
    })
})

/**
 * strings on an invite surface (the ask, the invite step, the entry to the invites page). the word scan
 * above misses them because they name no invite or friend, so every one carries a neutral ios twin
 * with no reward, money or points word at all (review A10, guideline 3.1.5)
 */
const INVITE_SURFACE_KEYS = [
    'setupRedesign.invite.desc',
    'profile.menu.rewards',
    'rewards.friendsEarnedYou',
    'home.carousel.invite.title',
    'home.carousel.invite.description',
    'home.carousel.latamInvite.title',
    'home.carousel.latamInvite.description',
]

/** the twin key for `ns.key`: the closest namespace above it that holds an iosCopy block owns it */
const twinOf = (catalog: Node, key: string): string | undefined => {
    const parts = key.split('.')
    for (let at = parts.length - 1; at > 0; at--) {
        let node: Node | string | undefined = catalog
        for (const part of [...parts.slice(0, at), 'iosCopy', ...parts.slice(at)]) {
            node = typeof node === 'string' || node === undefined ? undefined : node[part]
        }
        if (typeof node === 'string') return node
    }
    return undefined
}

describe('invite surfaces on ios', () => {
    it.each([
        ['en', en],
        ['es-419', es419],
        ['pt-BR', ptBR],
    ] as const)('%s has its own ios twin for every invite-surface key', (_, catalog) => {
        const missing = INVITE_SURFACE_KEYS.filter((key) => twinOf(catalog as unknown as Node, key) === undefined)
        expect(missing).toEqual([])
    })

    it.each(LOCALES)('%s renders no reward, money or points word next to an invite', async (locale) => {
        const strings = new Map(leaves(resolveIos((await loadMessages(locale)) as unknown as Node)))
        const offending = INVITE_SURFACE_KEYS.map((key) => [key, strings.get(key)] as const).filter(
            ([, text]) => text === undefined || EARNING.test(text) || DOLLARS.test(text)
        )
        expect(offending).toEqual([])
    })
})
