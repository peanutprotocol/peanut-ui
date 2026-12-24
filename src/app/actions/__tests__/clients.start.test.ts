/** @jest-environment node */
import { rpcUrls } from '@/constants/general.consts'

it('loading the clients contacts the RPCs of the wallet chain only, not of the recovery chains', async () => {
    process.env.NEXT_PUBLIC_ZERO_DEV_RECOVERY_BUNDLER_URL = 'https://bundler.example'
    const savedFetch = global.fetch
    const asked: string[] = []
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
        asked.push(String(input instanceof Request ? input.url : input).replace(/\/$/, ''))
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: true }), {
            headers: { 'content-type': 'application/json' },
        })
    }) as typeof fetch
    try {
        const { PUBLIC_CLIENTS_BY_CHAIN } = await import('../clients')
        const { PEANUT_WALLET_CHAIN } = await import('@/constants/zerodev.consts')
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(Object.keys(PUBLIC_CLIENTS_BY_CHAIN)).toHaveLength(4)
        expect(asked.sort()).toEqual([...rpcUrls[PEANUT_WALLET_CHAIN.id]].sort())
    } finally {
        global.fetch = savedFetch
    }
})
