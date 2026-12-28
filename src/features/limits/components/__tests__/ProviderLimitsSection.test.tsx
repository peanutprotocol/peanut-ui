/**
 * Limits drawers (Release 174 review, Kush): one card that can request a higher limit puts "Increase limits"
 * as the drawer's primary button; several keep one "Increase {currency} limit" link each; no "Got it".
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { ProviderLimit } from '../../providerLimits'
import ProviderLimitsSection from '../ProviderLimitsSection'

let canRequest: Record<string, boolean> = {}
jest.mock('@/hooks/useMantecaLimitIncrease', () => ({
    useMantecaLimitIncrease: ({ geo }: { geo: string }) => ({
        featureEnabled: true,
        eligible: !!canRequest[geo],
        inProgress: false,
        canRequest: !!canRequest[geo],
        request: null,
    }),
}))

const box = (currency: 'ARS' | 'BRL'): ProviderLimit => ({
    kind: 'manteca',
    currency,
    geo: currency === 'ARS' ? 'AR' : 'BR',
    monthlyLeft: '800',
    monthlyLimit: '1000',
    yearlyLeft: '9500',
    yearlyLimit: '12000',
    operations: ['deposit', 'withdraw', 'pay'],
})

const render = (boxes: ProviderLimit[], onRequest = jest.fn()) => {
    renderWithIntl(<ProviderLimitsSection title="Limits" boxes={boxes} onRequestHigherLimit={onRequest} />)
    return onRequest
}

it('one card that can request: the drawer primary is "Increase limits" and the card has no link', () => {
    canRequest = { AR: true }
    const onRequest = render([box('ARS')])
    const button = screen.getByRole('button', { name: 'Increase limits' })
    fireEvent.click(button)
    expect(onRequest).toHaveBeenCalledWith('AR')
    expect(screen.queryByText('Increase ARS limit')).not.toBeInTheDocument()
    expect(screen.queryByText('Got it')).not.toBeInTheDocument()
})

it('several cards that can request: one link per currency, no drawer button', () => {
    canRequest = { AR: true, BR: true }
    const onRequest = render([box('BRL'), box('ARS')])
    expect(screen.queryByRole('button', { name: 'Increase limits' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Increase BRL limit'))
    expect(onRequest).toHaveBeenCalledWith('BR')
    expect(screen.getByText('Increase ARS limit')).toBeInTheDocument()
})

it('two cards, only one can request: that one is the drawer primary', () => {
    canRequest = { BR: true }
    const onRequest = render([box('BRL'), box('ARS')])
    fireEvent.click(screen.getByRole('button', { name: 'Increase limits' }))
    expect(onRequest).toHaveBeenCalledWith('BR')
    expect(screen.queryByText(/Increase (ARS|BRL) limit/)).not.toBeInTheDocument()
})

it('nothing can request (upload off): no button at all', () => {
    canRequest = {}
    render([box('ARS')])
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
