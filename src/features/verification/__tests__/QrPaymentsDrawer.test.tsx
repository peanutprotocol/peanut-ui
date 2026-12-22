/**
 * The QR payments drawer shows its limits again, as on production (Aleks, 30 Nov 2026): one Limits section,
 * BRL then ARS, while QR payments work. No link leads to the old "Payment limits" page.
 */
import { screen, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { UserLimitsResponse } from '@/interfaces/interfaces'
import type { StatusWord } from '@/features/kyc-features/report'
import { QrPaymentsDrawer } from '../components/QrPaymentsDrawer'

let mockLimits: UserLimitsResponse | null = null
let mockPixBlock: string | null = null
jest.mock('@/hooks/useLimits', () => ({ useLimits: () => ({ limits: mockLimits }) }))
jest.mock('@/features/pix/usePixPayBlock', () => ({ usePixPayBlock: () => mockPixBlock }))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        capabilities: {
            routes: ['deposit', 'withdraw', 'pay'].map((operation) => ({
                operation,
                method: 'PIX_BR',
                provider: 'avenia',
                state: 'ready',
            })),
        },
    }),
}))
jest.mock('@/components/Provider/ProviderRow', () => ({ ProviderRow: () => null }))

const LIMITS: UserLimitsResponse = {
    bridge: null,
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

const render = (word: StatusWord | null) =>
    renderWithIntl(<QrPaymentsDrawer open onClose={jest.fn()} word={word} providerId="manteca-ar" />)

describe('QR payments drawer', () => {
    beforeEach(() => {
        mockLimits = LIMITS
        mockPixBlock = null
    })

    it('shows one Limits section: BRL left this month by operation, then ARS monthly and yearly', () => {
        render('available')
        const section = screen.getByRole('heading', { name: 'Limits' }).closest('section') as HTMLElement
        const text = section.textContent ?? ''
        expect(text.indexOf('BRL left this month')).toBeLessThan(text.indexOf('ARS · Add money, withdraw and pay'))
        expect(within(section).getByText('Add money')).toBeInTheDocument()
        expect(within(section).getByText('R$ 98,500')).toBeInTheDocument()
        expect(within(section).getByText('Withdraw and pay')).toBeInTheDocument()
        expect(within(section).getByText('R$ 104,200')).toBeInTheDocument()
        expect(within(section).getByText('ARS 184,000')).toBeInTheDocument()
        expect(within(section).getByText('ARS 2,500,000')).toBeInTheDocument()
    })

    it('keeps ARS alone when the residence blocks Pix payments', () => {
        mockPixBlock = 'residence'
        render('available')
        expect(screen.queryByText('BRL left this month')).not.toBeInTheDocument()
        expect(screen.getByText('ARS · Add money, withdraw and pay')).toBeInTheDocument()
    })

    it.each([
        ['no QR limit', 'available', { ...LIMITS, manteca: null, avenia: null }],
        ['limits not read', 'available', null],
        ['QR payments not working yet', 'under_review', LIMITS],
    ] as const)('shows no Limits section with %s', (_case, word, limits) => {
        mockLimits = limits
        render(word)
        expect(screen.queryByRole('heading', { name: 'Limits' })).not.toBeInTheDocument()
    })

    // Release 174 review: no "Got it" either; with no limit request to make, the drawer has no button
    it('has no Close or Got it control and no link to the old Payment limits page', () => {
        render('available')
        const drawer = screen.getByTestId('verification-qr-drawer')
        expect(within(drawer).queryAllByRole('button')).toEqual([])
        expect(within(drawer).queryByRole('link')).not.toBeInTheDocument()
    })
})
