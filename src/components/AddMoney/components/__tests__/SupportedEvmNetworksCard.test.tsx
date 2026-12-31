import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { loadMessages } from '@/i18n/app/messages'
import { EVM_DEPOSIT_TOKEN_EXCEPTIONS } from '@/constants/rhino.consts'
import SupportedEvmNetworksCard from '../SupportedEvmNetworksCard'

it('offers both preparation routes with the current EVM deposit configuration', async () => {
    render(
        <NextIntlClientProvider locale="en" messages={await loadMessages('en')} timeZone="UTC">
            <SupportedEvmNetworksCard />
        </NextIntlClientProvider>
    )

    fireEvent.click(screen.getByText('Have an unsupported asset?'))
    expect(screen.getAllByRole('link')).toHaveLength(2)
})

// The deposit address screen lists chains under "USDT USDC ETH"; a chain that
// accepts fewer tokens must say so, or a deposit of another token is lost.
it('names the token limit of every restricted EVM deposit chain', async () => {
    render(
        <NextIntlClientProvider locale="en" messages={await loadMessages('en')} timeZone="UTC">
            <SupportedEvmNetworksCard />
        </NextIntlClientProvider>
    )

    const restricted = Object.entries(EVM_DEPOSIT_TOKEN_EXCEPTIONS)
    expect(restricted.length).toBeGreaterThan(0)
    for (const [chain, tokens] of restricted) {
        expect(screen.getByText(`${chain} · ${tokens!.join('/')} only`)).toBeVisible()
    }
})
