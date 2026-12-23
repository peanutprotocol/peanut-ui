import { probeWhenVisible } from '../clients'

const setHidden = (hidden: boolean) => Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })

describe('the ranking probe', () => {
    afterEach(() => setHidden(false))

    it('sends nothing from a hidden tab, and asks the RPC from a visible one', async () => {
        const request = jest.fn(async () => true)
        const transport = { request } as unknown as Parameters<typeof probeWhenVisible>[0]['transport']

        setHidden(true)
        await probeWhenVisible({ transport })
        expect(request).not.toHaveBeenCalled()

        setHidden(false)
        await probeWhenVisible({ transport })
        expect(request).toHaveBeenCalledTimes(1)
        expect(request).toHaveBeenCalledWith({ method: 'net_listening' })
    })
})
