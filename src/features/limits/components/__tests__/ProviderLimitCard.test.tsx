/**
 * Manteca's box names the operations Manteca serves, renders both monthly and yearly remaining limits,
 * and shows live limit-increase status + an "Increase {currency} limit" link when eligible (TASK-26141).
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { RailOperation } from '@/types/capabilities'
import ProviderLimitCard from '../ProviderLimitCard'

let mockLimitIncrease = {
    featureEnabled: false,
    eligible: false,
    inProgress: false,
    canRequest: false,
    request: null as { status: string } | null,
}

jest.mock('@/hooks/useMantecaLimitIncrease', () => ({
    useMantecaLimitIncrease: () => mockLimitIncrease,
}))

const renderCard = (
    currency: string,
    operations: RailOperation[],
    opts?: { yearlyLeft?: string; onRequestHigherLimit?: jest.Mock }
) =>
    renderWithIntl(
        <ProviderLimitCard
            limit={{
                kind: 'manteca',
                currency,
                geo: currency === 'ARS' ? 'AR' : 'BR',
                monthlyLeft: '800',
                monthlyLimit: '1000',
                yearlyLeft: opts?.yearlyLeft ?? '9500',
                yearlyLimit: '12000',
                operations,
            }}
            onRequestHigherLimit={opts?.onRequestHigherLimit}
        />
    )

beforeEach(() => {
    mockLimitIncrease = {
        featureEnabled: false,
        eligible: false,
        inProgress: false,
        canRequest: false,
        request: null,
    }
})

it.each([
    [['pay'], 'Pay'],
    [['withdraw'], 'Withdraw'],
    [['withdraw', 'pay'], 'Withdraw and pay'],
    [['deposit'], 'Add money'],
    [['deposit', 'withdraw'], 'Add money and withdraw'],
    [['deposit', 'pay'], 'Add money and pay'],
    [['deposit', 'withdraw', 'pay'], 'Add money, withdraw and pay'],
] as [RailOperation[], string][])('%j reads "%s" with monthly and yearly rows', (operations, label) => {
    renderCard('BRL', operations)
    expect(screen.getByText(`BRL · ${label}`)).toBeInTheDocument()
    expect(screen.getByText('Left this month')).toBeInTheDocument()
    expect(screen.getByText('R$ 800')).toBeInTheDocument()
    expect(screen.getByText('Left this year')).toBeInTheDocument()
    expect(screen.getByText('R$ 9,500')).toBeInTheDocument()
})

it('shows the "Increase ARS limit" link when eligible and feature is enabled', () => {
    mockLimitIncrease = {
        featureEnabled: true,
        eligible: true,
        inProgress: false,
        canRequest: true,
        request: null,
    }
    const onRequest = jest.fn()
    renderCard('ARS', ['deposit', 'withdraw', 'pay'], { onRequestHigherLimit: onRequest })
    const btn = screen.getByTestId('request-higher-limit-AR')
    expect(btn).toHaveTextContent('Increase ARS limit')
    fireEvent.click(btn)
    expect(onRequest).toHaveBeenCalledWith('AR')
})

it('shows "Limit increase under review" banner and hides CTA while in progress', () => {
    mockLimitIncrease = {
        featureEnabled: true,
        eligible: true,
        inProgress: true,
        canRequest: false,
        request: { status: 'PENDING_REVIEW' },
    }
    renderCard('ARS', ['deposit', 'withdraw', 'pay'], { onRequestHigherLimit: jest.fn() })
    expect(screen.getByTestId('limit-increase-status-AR')).toHaveTextContent('Limit increase under review')
    expect(screen.queryByTestId('request-higher-limit-AR')).not.toBeInTheDocument()
})

it('shows "Additional document needed" banner and "Upload new document" CTA when rejected', () => {
    mockLimitIncrease = {
        featureEnabled: true,
        eligible: true,
        inProgress: false,
        canRequest: true,
        request: { status: 'REJECTED' },
    }
    const onRequest = jest.fn()
    renderCard('ARS', ['deposit', 'withdraw', 'pay'], { onRequestHigherLimit: onRequest })
    expect(screen.getByTestId('limit-increase-status-AR')).toHaveTextContent('Additional document needed')
    expect(screen.getByTestId('request-higher-limit-AR')).toHaveTextContent('Upload new document')
})

it('shows no link when the drawer owns the request (no onRequestHigherLimit)', () => {
    mockLimitIncrease = {
        featureEnabled: true,
        eligible: true,
        inProgress: false,
        canRequest: true,
        request: null,
    }
    renderCard('ARS', ['deposit', 'withdraw', 'pay'])
    expect(screen.queryByTestId('request-higher-limit-AR')).not.toBeInTheDocument()
})
