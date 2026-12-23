import { probeWhenVisible } from '../clients'

const setHidden = (hidden: boolean) => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
}

describe('the ranking probe', () => {
    afterEach(() => setHidden(false))

    it('waits in a hidden tab, and asks the RPC once when the tab is visible again', async () => {
        const request = jest.fn(async () => true)
        const transport = { request } as unknown as Parameters<typeof probeWhenVisible>[0]['transport']
        const settled = jest.fn()

        setHidden(true)
        const probe = probeWhenVisible({ transport }).then(settled)
        setHidden(true)
        await new Promise((resolve) => setTimeout(resolve, 20))
        // still pending: viem records no sample and starts no next round
        expect([request.mock.calls.length, settled.mock.calls.length]).toEqual([0, 0])

        setHidden(false)
        await probe
        expect(request).toHaveBeenCalledTimes(1)
        expect(request).toHaveBeenCalledWith({ method: 'net_listening' })
    })
})
