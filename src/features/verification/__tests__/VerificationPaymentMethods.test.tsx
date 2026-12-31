/**
 * "Payment methods" on the Verification screen (TASK-25133, spec 4.3): Accounts, QR payments,
 * Peanut Card and Crypto, in that order, each a name and one pill. The Accounts pill is the
 * Accounts drawer's own; a tap opens the row's drawer.
 */
import { fireEvent, screen, within } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { StatusWord } from '@/features/kyc-features/report'
import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { VerificationPaymentMethods } from '../components/VerificationPaymentMethods'

const e = (state: FeatureReportEntry['state'], more: Partial<FeatureReportEntry> = {}): FeatureReportEntry => ({
    state,
    ...more,
})
let mockReport: FeatureReport
let mockLoading = false
let mockAccountsWord: StatusWord | null = 'not_set_up'
const mockOpen = jest.fn()
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ capabilities: { features: mockReport }, isLoading: mockLoading }),
}))
jest.mock('../useAccountsDrawerModel', () => ({
    useAccountsDrawerModel: () => ({ model: { word: mockAccountsWord } }),
}))
jest.mock('../verificationDrawerParams', () => ({ useVerificationDrawer: () => ({ open: mockOpen }) }))

beforeEach(() => {
    mockReport = {
        qr: e('on'),
        bank: { ...e('ready'), accounts: {} },
        local: { ...e('refused'), accounts: {} },
        card: e('ready'),
    }
    mockLoading = false
    mockAccountsWord = 'not_set_up'
    mockOpen.mockReset()
})

const rowText = (drawer: string) => screen.getByTestId(`verification-row-${drawer}`).textContent

describe('VerificationPaymentMethods', () => {
    it('lists Accounts, QR payments, Peanut Card and Crypto in that order, under Payment methods', () => {
        renderWithIntl(<VerificationPaymentMethods />)
        expect(screen.getByText('Payment methods')).toBeInTheDocument()
        const rows = screen.getAllByTestId(/^verification-row-/).map((row) => row.dataset.testid)
        expect(rows).toEqual([
            'verification-row-accounts',
            'verification-row-qr',
            'verification-row-card',
            'verification-row-crypto',
        ])
        expect(screen.queryByText('Peanut to Peanut')).not.toBeInTheDocument()
    })

    it('reads the Accounts pill from the Accounts drawer, and each other pill from the report', () => {
        mockAccountsWord = 'action_needed'
        mockReport.card = e('setting_up', { inReview: true })
        renderWithIntl(<VerificationPaymentMethods />)
        expect(rowText('accounts')).toContain('Action needed')
        expect(rowText('qr')).toContain('Available')
        expect(rowText('card')).toContain('Under review')
        expect(rowText('crypto')).toContain('Available')
    })

    it('shows one pill per row and no second line', () => {
        renderWithIntl(<VerificationPaymentMethods />)
        const row = screen.getByTestId('verification-row-card')
        expect(
            within(row).getAllByText(/Available|Getting ready|Under review|Action needed|Not approved|Not set up/)
        ).toHaveLength(1)
        expect(row.textContent).toBe('Peanut CardNot set up')
    })

    it('Crypto reads Available before the ID check too', () => {
        const verify = e('action_required', { action: 'verify' })
        mockReport = { qr: verify, bank: { ...verify, accounts: {} }, local: { ...verify, accounts: {} }, card: verify }
        renderWithIntl(<VerificationPaymentMethods />)
        expect(rowText('qr')).toContain('Not set up')
        expect(rowText('card')).toContain('Not set up')
        expect(rowText('crypto')).toContain('Available')
    })

    it('leaves out a method not offered where the user lives', () => {
        mockReport.card = e('refused', { offered: false })
        renderWithIntl(<VerificationPaymentMethods />)
        expect(screen.queryByTestId('verification-row-card')).not.toBeInTheDocument()
    })

    it('keeps the card row for a card closed for the document, and reads Not available', () => {
        mockReport.card = e('refused', { reason: 'document_country_closed', offered: true })
        renderWithIntl(<VerificationPaymentMethods />)
        expect(rowText('card')).toBe('Peanut CardNot available')
        fireEvent.click(screen.getByTestId('verification-row-card'))
        expect(mockOpen).toHaveBeenCalledWith('card')
    })

    it('leaves the closed card out where no card is offered at all', () => {
        mockReport.card = e('refused', { reason: 'document_country_closed', offered: false })
        renderWithIntl(<VerificationPaymentMethods />)
        expect(screen.queryByTestId('verification-row-card')).not.toBeInTheDocument()
    })

    it('shows no pill while the report loads', () => {
        mockLoading = true
        renderWithIntl(<VerificationPaymentMethods />)
        expect(rowText('qr')).toBe('QR payments')
    })

    it.each(['accounts', 'qr', 'card', 'crypto'])('a tap on %s opens its drawer', (drawer) => {
        renderWithIntl(<VerificationPaymentMethods />)
        fireEvent.click(screen.getByTestId(`verification-row-${drawer}`))
        expect(mockOpen).toHaveBeenCalledWith(drawer)
    })
})
