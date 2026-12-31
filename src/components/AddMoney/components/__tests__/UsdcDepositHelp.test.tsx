import { act, fireEvent, render, screen } from '@testing-library/react'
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
    expect(openExternalUrl).toHaveBeenCalledWith(
        'https://www.bitpont.com/swap/polygon/pol/usdc/',
        expect.any(AbortSignal)
    )
})

it('opens only one route while the native browser is starting', async () => {
    jest.mocked(isCapacitor).mockReturnValue(true)
    let finish!: () => void
    const pending = new Promise<void>((resolve) => {
        finish = resolve
    })
    jest.mocked(openExternalUrl).mockReturnValueOnce(pending)
    const { container } = await mount()
    fireEvent.click(container.querySelector('summary')!)
    const [swap, bridge] = screen.getAllByRole('link')
    fireEvent.click(swap)
    fireEvent.click(bridge)
    expect(openExternalUrl).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    fireEvent.click(bridge)
    expect(openExternalUrl).toHaveBeenCalledTimes(2)
    expect(openExternalUrl).toHaveBeenLastCalledWith(bridge.getAttribute('href'), expect.any(AbortSignal))
})

it('cancels a delayed native launch when the payer leaves the deposit screen', async () => {
    jest.mocked(isCapacitor).mockReturnValue(true)
    const opened: string[] = []
    let finish!: () => void
    const loading = new Promise<void>((resolve) => {
        finish = resolve
    })
    jest.mocked(openExternalUrl).mockImplementationOnce(async (url, signal) => {
        // The native helper checks cancellation after importing the browser plugin.
        await loading
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
        opened.push(url)
    })
    const { container, unmount } = await mount()
    fireEvent.click(container.querySelector('summary')!)
    fireEvent.click(screen.getAllByRole('link')[0])
    expect(openExternalUrl).toHaveBeenCalledTimes(1)
    unmount()
    await act(async () => finish())
    expect(opened).toEqual([])
})

it('announces a failed native launch and lets the user retry', async () => {
    jest.mocked(isCapacitor).mockReturnValue(true)
    jest.mocked(openExternalUrl)
        .mockRejectedValueOnce(new Error('Browser unavailable'))
        .mockResolvedValueOnce(undefined)
    const { container } = await mount('es-AR')
    fireEvent.click(container.querySelector('summary')!)
    const [swap] = screen.getAllByRole('link')
    fireEvent.click(swap)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent((await loadMessages('es-AR')).common.genericError)
    expect(openExternalUrl).toHaveBeenCalledTimes(1)

    fireEvent.click(swap)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(openExternalUrl).toHaveBeenCalledTimes(2)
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
