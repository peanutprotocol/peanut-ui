import { JustaName } from '@justaname.id/sdk'
import { rpcUrls } from '@/constants/general.consts'
import { resolveAddressToUsername } from '../ens.utils'

jest.mock('@justaname.id/sdk', () => ({ JustaName: { init: jest.fn() } }))

const init = JustaName.init as jest.Mock
const ADDRESS = '0x0000000000000000000000000000000000000001'
const usedRpcs = () => init.mock.calls.map(([config]) => config.networks[0].providerUrl)

describe('resolveAddressToUsername', () => {
    const lookup = jest.fn()
    beforeEach(() => {
        jest.resetAllMocks()
        process.env.NEXT_PUBLIC_JUSTANAME_ENS_DOMAIN = 'peanut.me'
        init.mockReturnValue({ subnames: { getPrimaryNameByAddress: lookup } })
        jest.spyOn(console, 'error').mockImplementation(() => {})
    })

    it('asks one RPC when it answers, a missing name included', async () => {
        lookup.mockResolvedValue({ name: '' })
        await expect(resolveAddressToUsername(ADDRESS, 'https://peanut.me')).resolves.toBeNull()
        expect(usedRpcs()).toEqual([rpcUrls[1][0]])
    })

    it('asks the next RPC when the first one fails', async () => {
        lookup.mockRejectedValueOnce(new Error('403')).mockResolvedValue({ name: 'hugo0.peanut.me' })
        await expect(resolveAddressToUsername(ADDRESS, 'https://peanut.me')).resolves.toBe('hugo0')
        expect(usedRpcs()).toEqual(rpcUrls[1].slice(0, 2))
    })

    it('returns null when every RPC fails', async () => {
        lookup.mockRejectedValue(new Error('403'))
        await expect(resolveAddressToUsername(ADDRESS, 'https://peanut.me')).resolves.toBeNull()
        expect(usedRpcs()).toEqual(rpcUrls[1])
    })
})

it('every chain has a second RPC on another host to fall back to', () => {
    for (const urls of Object.values(rpcUrls)) {
        expect(new Set(urls.map((url) => new URL(url).hostname)).size).toBeGreaterThanOrEqual(2)
    }
})
