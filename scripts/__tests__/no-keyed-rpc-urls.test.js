/**
 * No RPC URL with a provider key in this repo: it is public, and src/ ships to
 * every browser. Strangers used the Chainstack key that was here until the
 * account was paused (2026-12-23, TASK-25793).
 */
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '../..')

const keyedRpcUrl = (key) =>
    new RegExp(
        [
            String.raw`(?:chainstack\.com|p2pify\.com)/(?:[\w-]+/)*${key}`,
            String.raw`alchemy(?:api)?\.(?:com|io)/v2/${key}`,
            String.raw`infura\.io/(?:ws/)?v3/${key}`,
            String.raw`quiknode\.pro/${key}`,
            String.raw`rpc\.ankr\.com/(?:[\w-]+/)+${key}`,
            String.raw`drpc\.(?:org|live)/[^\s'"\x60]*(?:dkey=|${key})`,
        ].join('|'),
        'i'
    )
const KEY = String.raw`[\w-]{16,}`
const LITERAL = keyedRpcUrl(KEY)
// Code can also put a key there with a template. In JSON (the chain list) `${…}` is plain text.
const LITERAL_OR_TEMPLATE = keyedRpcUrl(String.raw`(?:${KEY}|\$\{)`)

const keyedLines = (text, file = 'code.ts') => {
    const pattern = file.endsWith('.json') ? LITERAL : LITERAL_OR_TEMPLATE
    return text.split('\n').flatMap((line, i) => (pattern.test(line) ? [i + 1] : []))
}

const FAKE_KEY = 'a1'.repeat(16)

describe('RPC URLs with a provider key', () => {
    it.each([
        ['Chainstack', `https://arbitrum-mainnet.core.chainstack.com/${FAKE_KEY}`],
        ['Chainstack nodes', `https://nd-123-456-789.p2pify.com/${FAKE_KEY}`],
        ['Alchemy', `https://arb-mainnet.g.alchemy.com/v2/alch_${FAKE_KEY}`],
        ['Infura', `https://arbitrum-mainnet.infura.io/v3/${FAKE_KEY}`],
        ['Infura from an env var', 'https://arbitrum-mainnet.infura.io' + '/v3/' + '${process.env.NEXT_PUBLIC_KEY}'],
        ['QuickNode', `https://some-name.arbitrum-mainnet.quiknode.pro/${FAKE_KEY}/`],
        ['Ankr', `https://rpc.ankr.com/arbitrum/${FAKE_KEY}`],
        ['dRPC', `https://lb.drpc.org/ogrpc?network=arbitrum&dkey=${FAKE_KEY}`],
        ['dRPC path key', `https://lb.drpc.live/arbitrum/${FAKE_KEY}`],
    ])('recognises %s', (_name, url) => {
        expect(keyedLines(`first\n'${url}',`)).toEqual([2])
    })

    it.each([
        'https://arbitrum-sepolia.drpc.org',
        'https://arb1.arbitrum.io/rpc',
        'https://ethereum-rpc.publicnode.com',
        'https://scroll-mainnet.chainstacklabs.com',
        'https://rpc.ankr.com/arbitrum',
    ])('allows the public %s', (url) => {
        expect(keyedLines(`'${url}',`)).toEqual([])
    })

    it('finds a real key in JSON, not a placeholder', () => {
        expect(keyedLines(`"https://mainnet.infura.io/v3/${FAKE_KEY}"`, 'chains.json')).toEqual([1])
        expect(keyedLines('"https://mainnet.infura.io/v3/' + '${INFURA_API_KEY}"', 'chains.json')).toEqual([])
    })

    it('are in no tracked file (only the place is printed, never the key)', () => {
        const files = execFileSync('git', ['grep', '-lIiE', 'chainstack|p2pify|alchemy|infura|quiknode|ankr|drpc'], {
            cwd: ROOT,
            encoding: 'utf8',
        })
            .split('\n')
            // this file builds sample URLs from a template, which is what the check looks for
            .filter((file) => file && file !== path.relative(ROOT, __filename))
        const found = files.flatMap((file) =>
            keyedLines(readFileSync(path.join(ROOT, file), 'utf8'), file).map((line) => `${file}:${line}`)
        )
        expect(found).toEqual([])
    })
})
