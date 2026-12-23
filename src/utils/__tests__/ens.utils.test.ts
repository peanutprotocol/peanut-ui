import { JustaName } from '@justaname.id/sdk'
import { rpcUrls } from '@/constants/general.consts'
import { lookupPrimaryNameOnChain } from '../ens-onchain.utils'
import { resolveAddressToUsername } from '../ens.utils'

jest.mock('@justaname.id/sdk', () => ({ JustaName: { init: jest.fn() } }))
jest.mock('../ens-onchain.utils', () => ({ lookupPrimaryNameOnChain: jest.fn() }))

const onChain = lookupPrimaryNameOnChain as jest.Mock
const ADDRESS = '0x0000000000000000000000000000000000000001'

describe('resolveAddressToUsername', () => {
    const service = jest.fn()
    const resolve = () => resolveAddressToUsername(ADDRESS, 'https://peanut.me')

    beforeEach(() => {
        jest.resetAllMocks()
        process.env.NEXT_PUBLIC_JUSTANAME_ENS_DOMAIN = 'peanut.me'
        ;(JustaName.init as jest.Mock).mockReturnValue({ subnames: { getPrimaryNameByAddress: service } })
        jest.spyOn(console, 'error').mockImplementation(() => {})
    })

    it.each([
        ['hugo0.peanut.me', 'hugo0'],
        ['alice.eth.', 'alice.eth'],
        ['', null],
    ])('trusts the JustaName answer %j', async (name, username) => {
        service.mockResolvedValue({ name })
        await expect(resolve()).resolves.toBe(username)
        expect(onChain).not.toHaveBeenCalled()
    })

    it('reads the name from the chain when JustaName answers 403, and asks JustaName only once', async () => {
        service.mockRejectedValue(new Error('Request failed with status code 403'))
        onChain.mockResolvedValue('hugo0.peanut.me')
        await expect(resolve()).resolves.toBe('hugo0')
        expect(onChain).toHaveBeenCalledWith(ADDRESS)
        expect(service).toHaveBeenCalledTimes(1)
    })

    it('returns null when both fail', async () => {
        service.mockRejectedValue(new Error('403'))
        onChain.mockRejectedValue(new Error('rpc down'))
        await expect(resolve()).resolves.toBeNull()
    })
})

it('every chain has a second RPC on another host to fall back to', () => {
    for (const urls of Object.values(rpcUrls)) {
        expect(new Set(urls.map((url) => new URL(url).hostname)).size).toBeGreaterThanOrEqual(2)
    }
})
