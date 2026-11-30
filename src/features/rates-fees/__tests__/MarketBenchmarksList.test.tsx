/** @jest-environment jsdom */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { MarketBenchmarksList } from '../MarketBenchmarksList'
import { RateInfoDrawer } from '../RateInfoDrawer'

const mockRates = jest.fn()
jest.mock('../useRatesAndFees', () => ({
    useAllDisplayRates: () => mockRates(),
    useReferenceBenchmarks: () => ({ data: undefined, isLoading: false }),
}))

const rowValue = (label: string) =>
    screen.getByText(label).closest('.ds-data-row')?.querySelector('.ds-data-row-value')?.textContent

describe('MarketBenchmarksList', () => {
    it('labels each pair in Peanut’s order: what adding money costs, then what withdrawing pays', () => {
        renderWithIntl(
            <MarketBenchmarksList
                benchmarks={[
                    { key: 'cripto', buy: '1752.6', sell: '1758.08', effectiveAt: '2026-11-27T10:45:00.000Z' },
                    { key: 'tarjeta', buy: null, sell: '2210', effectiveAt: '2026-11-27T10:45:00.000Z' },
                ]}
            />
        )

        expect(screen.getByText('Add money · Withdraw / QR')).toBeInTheDocument()
        expect(rowValue('Dólar cripto')).toBe('1,758 · 1,753')
        expect(rowValue('Dólar tarjeta')).toBe('2,210 · —')
    })

    it('says the rate is unavailable instead of leaving an empty card when the reference feed fails', () => {
        renderWithIntl(<MarketBenchmarksList benchmarks={[]} />)

        expect(screen.getByText('Rate currently unavailable')).toBeInTheDocument()
        expect(screen.queryByText('Add money · Withdraw / QR')).not.toBeInTheDocument()
    })
})

describe('RateInfoDrawer', () => {
    it('shows one unavailable line instead of blank rates when /fx/rates fails', () => {
        mockRates.mockReturnValue({ data: undefined, isLoading: false })
        renderWithIntl(<RateInfoDrawer open onClose={jest.fn()} currency="ARS" />)

        expect(screen.getAllByText('Rate currently unavailable')).toHaveLength(1)
        expect(screen.queryByText('Add money')).not.toBeInTheDocument()
    })

    it('says a locked withdrawal rate is locked for the withdrawal, not for a payment', () => {
        mockRates.mockReturnValue({ data: undefined, isLoading: false })
        renderWithIntl(
            <RateInfoDrawer open onClose={jest.fn()} currency="ARS" lockedRate={1716.55} lockMode="withdraw" />
        )

        expect(screen.getByText('Locked for this withdrawal.')).toBeInTheDocument()
        expect(screen.getByText('1 USD = 1,716.55 ARS')).toBeInTheDocument()
    })
})
