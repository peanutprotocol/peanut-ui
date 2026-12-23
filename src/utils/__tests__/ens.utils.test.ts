/** @jest-environment node */
import { JustaName } from '@justaname.id/sdk'
import { decodeFunctionData, encodeErrorResult, encodeFunctionResult, parseAbi, type Hex } from 'viem'
import { rpcUrls } from '@/constants/general.consts'
import { resolveAddressToUsername } from '../ens.utils'

jest.mock('@justaname.id/sdk', () => ({ JustaName: { init: jest.fn() } }))

const HUGO = '0x0000000000000000000000000000000000000001'
const SLOW = '0x0000000000000000000000000000000000000002'
const OFF_CHAIN = '0x0000000000000000000000000000000000000003'
const GATEWAY = 'https://attacker.example/lookup'
const reverseAbi = parseAbi([
    'function reverseWithGateways(bytes reverseName, uint256 coinType, string[] gateways) view returns (string, address, address)',
])
const offchainAbi = parseAbi([
    'error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData)',
])

describe('resolveAddressToUsername', () => {
    const service = jest.fn()
    const resolve = (address = HUGO) => resolveAddressToUsername(address, 'https://peanut.me')
    const savedFetch = global.fetch
    let requested: string[]
    let chainUp: boolean

    /** A mainnet RPC that knows one name, hangs for one address and sends a third one to a gateway. */
    const rpc = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url = String(input instanceof Request ? input.url : input)
        requested.push(url)
        if (!chainUp) return new Response('down', { status: 503 })
        const { id, params } = JSON.parse(String(init?.body))
        const [address] = decodeFunctionData({ abi: reverseAbi, data: params[0].data as Hex }).args
        if (address === SLOW) return new Promise(() => undefined)
        if (address === OFF_CHAIN) {
            const data = encodeErrorResult({
                abi: offchainAbi,
                errorName: 'OffchainLookup',
                args: [params[0].to, [GATEWAY], '0x', '0x00000000', '0x'],
            })
            return Response.json({ jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted', data } })
        }
        const result = encodeFunctionResult({
            abi: reverseAbi,
            functionName: 'reverseWithGateways',
            result: ['hugo0.peanut.me', HUGO, HUGO],
        })
        return Response.json({ jsonrpc: '2.0', id, result })
    }

    beforeEach(() => {
        jest.resetAllMocks()
        process.env.NEXT_PUBLIC_JUSTANAME_ENS_DOMAIN = 'peanut.me'
        ;(JustaName.init as jest.Mock).mockReturnValue({ subnames: { getPrimaryNameByAddress: service } })
        jest.spyOn(console, 'error').mockImplementation(() => {})
        service.mockRejectedValue(new Error('Request failed with status code 403'))
        requested = []
        chainUp = true
        global.fetch = jest.fn(rpc) as typeof fetch
    })
    afterAll(() => {
        global.fetch = savedFetch
    })

    it.each([
        ['hugo0.peanut.me', 'hugo0'],
        ['alice.eth.', 'alice.eth'],
        ['', null],
    ])('trusts the JustaName answer %j', async (name, username) => {
        service.mockResolvedValue({ name })
        await expect(resolve()).resolves.toBe(username)
        expect(requested).toEqual([])
    })

    it('reads the name from the chain when JustaName answers 403, and asks JustaName only once', async () => {
        await expect(resolve()).resolves.toBe('hugo0')
        expect(service).toHaveBeenCalledTimes(1)
    })

    it('returns null when both fail', async () => {
        chainUp = false
        await expect(resolve()).resolves.toBeNull()
    })

    it('never sends a request to a gateway that a resolver names', async () => {
        await expect(resolve(OFF_CHAIN)).resolves.toBeNull()
        const hosts = new Set(requested.map((url) => new URL(url).host))
        expect([...hosts].every((host) => rpcUrls[1].some((url) => new URL(url).host === host))).toBe(true)
        expect(requested.length).toBeGreaterThan(0)
    })

    it('a stalled lookup ends by itself and does not hold up another one', async () => {
        const stalled = resolve(SLOW)
        const settled = jest.fn()
        void stalled.then(settled)
        await expect(resolve(HUGO)).resolves.toBe('hugo0')
        expect(settled).not.toHaveBeenCalled()
        await expect(stalled).resolves.toBeNull()
    })
})

it('every chain has a second RPC on another host to fall back to', () => {
    for (const urls of Object.values(rpcUrls)) {
        expect(new Set(urls.map((url) => new URL(url).hostname)).size).toBeGreaterThanOrEqual(2)
    }
})
