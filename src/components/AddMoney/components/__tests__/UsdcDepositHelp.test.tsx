import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { loadMessages } from '@/i18n/app/messages'
import { isCapacitor, openExternalUrl } from '@/utils/capacitor'
import UsdcDepositHelp from '../UsdcDepositHelp'

jest.mock('@/utils/capacitor', () => ({ isCapacitor: jest.fn(), openExternalUrl: jest.fn() }))

const polygon = { family: 'evm', id: '137', rhinoName: 'MATIC_POS', deposit: {} }
const arbitrum = { family: 'evm', id: '42161', rhinoName: 'ARBITRUM', deposit: {} }
const mockChains = [polygon, arbitrum]

jest.mock('@/constants/chainRegistry.consts', () => ({
    get CHAIN_REGISTRY() {
        return mockChains
    },
}))
jest.mock('@/constants/rhino.consts', () => ({ getSupportedTokens: () => [{ name: 'USDC' }, { name: 'ETH' }] }))

beforeEach(() => {
    jest.clearAllMocks()
    mockChains.splice(0, mockChains.length, polygon, arbitrum)
    jest.mocked(isCapacitor).mockReturnValue(false)
})

async function mount(locale: Parameters<typeof loadMessages>[0] = 'en') {
    return render(
        <NextIntlClientProvider locale={locale} messages={await loadMessages(locale)} timeZone="UTC">
            <UsdcDepositHelp />
        </NextIntlClientProvider>
    )
}

it.each(['en', 'es-419', 'es-AR', 'pt-BR', 'zh-Hans'] as const)('shows fixed review links in %s', async (locale) => {
    const { container } = await mount(locale)
    expect(container.querySelector('details')).not.toHaveAttribute('open')
    fireEvent.click(container.querySelector('summary')!)
    const links = screen.getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
        'https://www.bitpont.com/swap/polygon/pol/usdc/',
        'https://www.bitpont.com/bridge/avalanche/usdc/arbitrum/usdc/',
    ])
    for (const link of links) expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(openExternalUrl).not.toHaveBeenCalled()
})

it('uses the native browser only after selection', async () => {
    jest.mocked(isCapacitor).mockReturnValue(true)
    await mount()
    fireEvent.click(screen.getByText('Have an unsupported asset?'))
    fireEvent.click(screen.getByText('Swap POL for USDC on Polygon'))
    expect(openExternalUrl).toHaveBeenCalledTimes(1)
    expect(openExternalUrl).toHaveBeenCalledWith('https://www.bitpont.com/swap/polygon/pol/usdc/')
})

it('omits unsupported destinations and unnecessary conversions', async () => {
    mockChains.splice(0, mockChains.length, { ...polygon, deposit: { tokens: ['USDT'] } }, arbitrum, {
        family: 'evm',
        id: '43114',
        rhinoName: 'AVALANCHE',
        deposit: {},
    })
    const { container } = await mount()
    expect(container).toBeEmptyDOMElement()
})
