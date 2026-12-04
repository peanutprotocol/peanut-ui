/**
 * Manteca's box names what its one amount covers: the operations Manteca serves for the user (review L4,
 * 30 Nov 2026). Beside Avenia's box, Manteca serving only QR payments in Brazil reads "Pay".
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { RailOperation } from '@/types/capabilities'
import ProviderLimitCard from '../ProviderLimitCard'

const render = (currency: string, operations: RailOperation[]) =>
    renderWithIntl(<ProviderLimitCard limit={{ kind: 'monthly', currency, left: '800', operations }} />)

it.each([
    [['pay'], 'Pay'],
    [['withdraw'], 'Withdraw'],
    [['withdraw', 'pay'], 'Withdraw and pay'],
    [['deposit'], 'Add money'],
    [['deposit', 'withdraw'], 'Add money and withdraw'],
    [['deposit', 'pay'], 'Add money and pay'],
    [['deposit', 'withdraw', 'pay'], 'Add money, withdraw and pay'],
] as [RailOperation[], string][])('%j reads "%s"', (operations, label) => {
    render('BRL', operations)
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.getByText('BRL left this month')).toBeInTheDocument()
})
