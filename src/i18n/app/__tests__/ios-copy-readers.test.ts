/**
 * an iosCopy twin shows only when the component reads the twin's own namespace
 * through useAppTranslations. plain useTranslations, or a parent or child
 * namespace, renders the base string on ios too (TASK-25403).
 * the scan follows `const t = useTranslations('ns')` bindings and the literal
 * keys passed to `t(...)`, `t.rich(...)`, `t.markup(...)` and `t.raw(...)`.
 */
import { readdirSync, readFileSync } from 'fs'
import { join, relative } from 'path'
import en from '../messages/en.json'

type Node = { [key: string]: Node | string }

const SRC = join(__dirname, '../../..')

/** every string with an ios twin, as its full catalog key, mapped to the namespace that owns the twin */
const twinOwners = (node: Node, path = ''): Array<[string, string]> =>
    Object.entries(node).flatMap(([key, value]) => {
        if (typeof value === 'string') return []
        const at = path ? `${path}.${key}` : key
        if (key !== 'iosCopy') return twinOwners(value, at)
        const keys = (twin: Node, prefix: string): string[] =>
            Object.entries(twin).flatMap(([k, v]) => (typeof v === 'string' ? [prefix + k] : keys(v, `${prefix}${k}.`)))
        return keys(value, '').map((k): [string, string] => [`${path}.${k}`, path])
    })

const TWINS = twinOwners(en as unknown as Node)

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** a template key such as `type.${kind}` matches any twin key in its place */
const keyPattern = (key: string) =>
    new RegExp(
        `^${key
            .split(/\$\{[^}]*\}/)
            .map(escape)
            .join('[\\w.]+')}$`
    )

const sourceFiles = () =>
    (readdirSync(SRC, { recursive: true }) as string[])
        .filter((file) => /\.tsx?$/.test(file) && !/(__tests__|\.test\.|\.d\.ts$)/.test(file))
        .map((file) => join(SRC, file))

/** each twin key a file renders without its ios twin, as `file: hook('ns') key` */
const missedTwins = (file: string): string[] => {
    const source = readFileSync(file, 'utf8')
    const bindings = source.matchAll(/const (\w+) = (useTranslations|useAppTranslations)\(\s*['"]([\w.]*)['"]\s*\)/g)
    return [...bindings].flatMap(([, name, hook, namespace]) => {
        const calls = source.matchAll(
            new RegExp(`\\b${name}(?:\\.(?:rich|markup|raw))?\\(\\s*(['"\`])([^'"\`]+)\\1`, 'g')
        )
        return [...calls].flatMap(([, , key]) => {
            const full = keyPattern(namespace ? `${namespace}.${key}` : key)
            return TWINS.filter(
                ([twinKey, owner]) => full.test(twinKey) && !(hook === 'useAppTranslations' && namespace === owner)
            ).map(([twinKey]) => `${relative(SRC, file)}: ${hook}('${namespace}') ${twinKey}`)
        })
    })
}

describe('components render the ios twin', () => {
    it('finds the strings that have a twin', () => {
        expect(TWINS).toEqual(expect.arrayContaining([['transaction.perk.subtitle', 'transaction']]))
        expect(TWINS.length).toBeGreaterThan(30)
    })

    it('reads a template key as a wildcard', () => {
        expect(keyPattern('type.${kind}').test('type.reward')).toBe(true)
        expect(keyPattern('perk.subtitle').test('perk.title')).toBe(false)
    })

    // the invite surfaces of review A10: each reader must pick up the neutral ios twin
    it.each([
        ['components/Setup/redesign/Invite/InviteScreen.tsx', 'setupRedesign.invite.desc'],
        ['components/Profile/index.tsx', 'profile.menu.rewards'],
        ['app/(mobile-ui)/rewards/invites/page.tsx', 'rewards.friendsEarnedYou'],
        ['features/attention/surfaces/zone/InviteCard.tsx', 'home.carousel.invite.description'],
        ['features/attention/surfaces/zone/InviteCard.tsx', 'home.carousel.latamInvite.title'],
        ['features/attention/surfaces/zone/InviteCard.tsx', 'home.carousel.latamInvite.description'],
    ])('%s reads the ios twin of %s', (file, key) => {
        expect(TWINS.map(([twinKey]) => twinKey)).toContain(key)
        expect(readFileSync(join(SRC, file), 'utf8')).toContain(key.split('.').pop())
        expect(missedTwins(join(SRC, file))).toEqual([])
    })

    it('every file reads twin keys through useAppTranslations on the twin namespace', () => {
        const files = sourceFiles()
        expect(files.length).toBeGreaterThan(500)
        expect(files.flatMap(missedTwins)).toEqual([])
    })
})
