/** @jest-environment node */
import { createPublicClient } from 'viem'
import { arbitrum, scroll } from 'viem/chains'
import { PEANUT_API_URL, rpcUrls } from '@/constants/general.consts'
import { getTransportWithFallback, type ChainId } from '../clients'

jest.mock('@/utils/auth-token', () => ({
    authReady: async () => {},
    getAuthHeaders: () => ({ Authorization: 'Bearer session' }),
}))

describe('our API as the last RPC', () => {
    const ADDRESS = '0x0000000000000000000000000000000000000001'
    const OURS = `${PEANUT_API_URL}/rpc/${arbitrum.id}`
    const savedFetch = global.fetch
    let calls: { url: string; method: string; auth: string | null }[]
    let publicRpc: (method: string) => Response
    const ok = (id: number, result: unknown) =>
        new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
            headers: { 'content-type': 'application/json' },
        })
    const reads = () => calls.filter((call) => call.method !== 'net_listening')

    beforeEach(() => {
        calls = []
        publicRpc = () => new Response('limited', { status: 429 })
        global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input instanceof Request ? input.url : input).replace(/\/$/, '')
            const { id, method } = JSON.parse(String(init?.body))
            calls.push({ url, method, auth: new Headers(init?.headers).get('authorization') })
            if (method === 'net_listening') return ok(id, true)
            return url === OURS ? ok(id, '0x2d') : publicRpc(method)
        }) as typeof fetch
    })
    afterEach(() => {
        global.fetch = savedFetch
    })

    const clientFor = (chain: typeof arbitrum | typeof scroll) =>
        createPublicClient({ chain, transport: getTransportWithFallback(chain.id as ChainId) })

    it('is asked with the session after every public RPC refused', async () => {
        await expect(clientFor(arbitrum).getBalance({ address: ADDRESS })).resolves.toBe(45n)
        expect(
            reads()
                .map((call) => call.url)
                .sort()
        ).toEqual([...rpcUrls[arbitrum.id], OURS].sort())
        expect(reads().at(-1)).toEqual({ url: OURS, method: 'eth_getBalance', auth: 'Bearer session' })
        // the session goes to our API only
        expect(calls.filter((call) => call.url !== OURS).every((call) => call.auth === null)).toBe(true)
    })

    it('is not asked while a public RPC answers, and gets no ranking probe', async () => {
        publicRpc = () => ok(1, '0x7')
        const client = clientFor(arbitrum)
        for (let i = 0; i < 10; i++) await expect(client.getBalance({ address: ADDRESS })).resolves.toBe(7n)
        expect(calls.some((call) => call.url === OURS)).toBe(false)
        expect(reads()).toHaveLength(10)
        // one probe loop for the client, not one per request
        expect(calls.length - reads().length).toBe(rpcUrls[arbitrum.id].length)
    })

    it('a revert from a public RPC is the answer: nobody else is asked', async () => {
        publicRpc = () =>
            new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: 3, message: 'execution reverted' } }), {
                headers: { 'content-type': 'application/json' },
            })
        await expect(clientFor(arbitrum).call({ to: ADDRESS, data: '0x' })).rejects.toThrow('reverted')
        expect(reads()).toHaveLength(1)
    })

    it('a chain our API does not serve keeps its public RPCs only', async () => {
        await expect(
            createPublicClient({ chain: scroll, transport: getTransportWithFallback(scroll.id as ChainId) }).request(
                { method: 'eth_blockNumber' },
                { retryCount: 0 }
            )
        ).rejects.toThrow('429')
        expect(calls.some((call) => call.url.startsWith(PEANUT_API_URL))).toBe(false)
    })
})
