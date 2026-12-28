/**
 * "Providers and limits" (smoke test, 30 Nov 2026): the providers, then their limits in one Limits section
 * (Aleks: layout A), and nothing links to the old "Payment limits" page any more.
 */
import { screen, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { UserLimitsResponse } from '@/interfaces/interfaces'
import { ProvidersLimitsDrawer } from '../components/ProvidersLimitsDrawer'

let mockLimits: UserLimitsResponse | null = null
jest.mock('@/hooks/useLimits', () => ({ useLimits: () => ({ limits: mockLimits }) }))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: {
            routes: ['deposit', 'withdraw'].map((operation) => ({
                operation,
                method: 'PIX_BR',
                provider: 'avenia',
                state: 'ready',
            })),
        },
    }),
}))
jest.mock('@/components/Provider/ProviderHelp', () => ({ ProviderHelp: () => null }))

const render = () =>
    renderWithIntl(
        <ProvidersLimitsDrawer
            open
            onClose={jest.fn()}
            accountsProvider="bridge-eea"
            transferProviders={['manteca-ar', 'avenia-br']}
        />
    )

const ALL: UserLimitsResponse = {
    bridge: { onRampPerTransaction: '100000', offRampPerTransaction: '100000', asset: 'USD' },
    manteca: [
        {
            exchangeCountry: 'ARG',
            type: 'EXCHANGE',
            asset: 'ARS',
            yearlyLimit: '3000000',
            availableYearlyLimit: '2500000',
            monthlyLimit: '250000',
            availableMonthlyLimit: '184000',
        },
    ],
    avenia: {
        currency: 'BRL',
        deposit: { brlLeft: '98500.00', usdLeft: '18100.00', blocked: false },
        payout: { brlLeft: '104200.00', usdLeft: '19150.00', blocked: false },
    },
    unavailable: [],
}

describe('Providers and limits', () => {
    beforeEach(() => {
        mockLimits = ALL
    })

    it('shows what is left this month and year in the Limits box of each provider that sets a limit', () => {
        render()
        const drawer = screen.getByTestId('verification-providers-drawer')
        const ars = within(drawer).getByText('ARS · Add money, withdraw and pay').closest('.space-y-3') as HTMLElement
        expect(within(ars).getByText('Left this month')).toBeInTheDocument()
        expect(within(ars).getByText('ARS 184,000')).toBeInTheDocument()
        expect(within(ars).getByText('Left this year')).toBeInTheDocument()
        expect(within(ars).getByText('ARS 2,500,000')).toBeInTheDocument()
        const brl = within(drawer).getByText('BRL left this month').closest('.space-y-3') as HTMLElement
        expect(within(brl).getByText('Add money')).toBeInTheDocument()
        expect(within(brl).getByText('R$ 98,500')).toBeInTheDocument()
        expect(within(brl).getByText('Withdraw')).toBeInTheDocument()
        expect(within(brl).getByText('R$ 104,200')).toBeInTheDocument()
    })

    it('lists the providers first, then one Limits section with the boxes in the order of the providers', () => {
        render()
        const drawer = screen.getByTestId('verification-providers-drawer')
        const section = within(drawer).getByRole('heading', { name: 'Limits' }).closest('section') as HTMLElement
        expect(within(section).queryByText('Avenia')).not.toBeInTheDocument()
        const text = drawer.textContent ?? ''
        const at = (s: string) => text.indexOf(s)
        expect(at('Bridge')).toBeLessThan(at('Manteca'))
        expect(at('Manteca')).toBeLessThan(at('Avenia'))
        expect(at('Avenia')).toBeLessThan(at('Limits'))
        expect(at('Limits')).toBeLessThan(at('ARS · Add money, withdraw and pay'))
        expect(at('ARS · Add money, withdraw and pay')).toBeLessThan(at('BRL left this month'))
    })

    it('has no link to the old Payment limits page', () => {
        render()
        expect(screen.queryByRole('button', { name: 'Limits' })).not.toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Limits' })).not.toBeInTheDocument()
    })

    it('shows no Limits section with Bridge alone, and none before the limits are read', () => {
        mockLimits = { ...ALL, manteca: null, avenia: null }
        render()
        expect(screen.queryByRole('heading', { name: 'Limits' })).not.toBeInTheDocument()
        expect(screen.queryByText('$100,000')).not.toBeInTheDocument()
        mockLimits = null
        render()
        expect(screen.queryByRole('heading', { name: 'Limits' })).not.toBeInTheDocument()
    })
})
