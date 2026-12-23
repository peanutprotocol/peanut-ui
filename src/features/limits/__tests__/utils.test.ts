import {
    brlOperationsServedBy,
    formatAmountWithCurrency,
    getLimitsWarningCardProps,
    mantecaBrlLimitApplies,
    overLimitAction,
} from '../utils'

// review 2, finding 5: inside Avenia's Pix gate and outside its QR gate, Manteca still serves the QR payment
describe('whose BRL limits apply, per operation', () => {
    const route = (operation: string, provider: string) => ({ operation, method: 'PIX_BR', provider, state: 'ready' })
    const pixGateOnly = [route('deposit', 'avenia'), route('withdraw', 'avenia'), route('pay', 'manteca')]

    it('names the operations each provider serves from their own routes', () => {
        expect(brlOperationsServedBy(pixGateOnly as never, 'avenia')).toEqual(['deposit', 'withdraw'])
        expect(brlOperationsServedBy(pixGateOnly as never, 'manteca')).toEqual(['pay'])
    })

    it.each([
        ['Manteca still serves the QR payment', pixGateOnly, true],
        ['every Pix route names Avenia', ['deposit', 'withdraw', 'pay'].map((op) => route(op, 'avenia')), false],
        ['every Pix route names Manteca', ['deposit', 'withdraw', 'pay'].map((op) => route(op, 'manteca')), true],
        ['no Pix route is known', [], true],
    ])('Manteca’s BRL limit applies when %s: %s', (_label, routes, applies) => {
        expect(mantecaBrlLimitApplies(routes as never)).toBe(applies)
    })
})

describe('a limit is stated in full and never above the real one', () => {
    it.each([
        // the card writes pesos like the amount field above it
        [2996540.25, 'ARS 2,996,540.25', 'ARS 2.996.540,25'],
        [987654.329, 'ARS 987,654.32', 'ARS 987.654,32'],
    ])('%s', (left, text, cardText) => {
        expect(formatAmountWithCurrency(left, 'ARS')).toBe(text)
        const card = getLimitsWarningCardProps({
            validation: { isBlocking: true, isWarning: false, remainingLimit: left, limitCurrency: 'ARS' } as never,
            flowType: 'offramp',
            currency: 'ARS',
        })
        expect(card?.items[0]?.amount).toBe(cardText)
    })

    it('an unreadable figure is a dash, never 0', () => {
        expect(formatAmountWithCurrency(NaN, 'ARS')).toBe('ARS —')
    })
})

// Release 174 review: over the limit the primary button is the action, never a disabled Continue
describe('overLimitAction', () => {
    const block = (perTransaction: boolean) => ({
        type: 'error' as const,
        items: [{ text: '', kind: 'limit-amount' as const, perTransaction }],
    })

    it('is null when the card does not block', () => {
        expect(overLimitAction(null, true)).toBeNull()
        expect(overLimitAction({ type: 'attention', items: [] }, true)).toBeNull()
    })

    it('asks for a higher limit when the upload is on', () => {
        expect(overLimitAction(block(false), true)).toBe('increase')
    })

    it('goes to support when the upload is off', () => {
        expect(overLimitAction(block(false), false)).toBe('support')
    })

    it('goes to support for a per-transaction limit, which a request cannot raise', () => {
        expect(overLimitAction(block(true), true)).toBe('support')
    })
})
