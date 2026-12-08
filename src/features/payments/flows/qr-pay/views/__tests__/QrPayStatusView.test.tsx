/**
 * @jest-environment jsdom
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { QrPayStatusView } from '../QrPayStatusView'

let mockFlow: Record<string, unknown> = {}
let mockReceipt: unknown = null

jest.mock('next/navigation', () => ({
    ...jest.requireActual('next/navigation'),
    useRouter: () => ({ push: jest.fn() }),
    usePathname: () => '/qr-pay',
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { accounts: [] }, fetchUser: jest.fn() }),
}))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('@/hooks/useTransactionDetailsDrawer', () => ({
    useTransactionDetailsDrawer: () => ({ isTransactionSelected: () => false, closeTransactionDetails: jest.fn() }),
}))
jest.mock('@/components/TransactionDetails/TransactionDetailsDrawer', () => ({ TransactionDetailsDrawer: () => null }))
jest.mock('../../QrPayFlowContext', () => ({ useQrPayFlow: () => mockFlow }))
jest.mock('../../useQrReceipt', () => ({ useQrReceipt: () => mockReceipt }))

// Chip, ui#4533: a Pix pay-route payment that did not settle has no history entry, so no receipt
describe('QrPayStatusView names a payment without a receipt', () => {
    // Chip, ui#4533: an Avenia recovery can return less than the debit, so no dollar figure without the refund's own
    it('a refunded Pix pay-route payment names the merchant and the reais, and claims no dollar figure', () => {
        mockReceipt = null
        mockFlow = {
            paymentStatus: 'refunded',
            paymentNeedsSupport: false,
            paidTo: 'PADARIA CENTRAL',
            paidLocalAmount: '55',
            currency: { code: 'BRL', symbol: 'BRL', price: 5.5 },
            usdAmount: '10',
        }
        renderWithIntl(<QrPayStatusView />)
        expect(
            screen.getByText("R$55 to PADARIA CENTRAL didn't go through. The money is back in your balance.")
        ).toBeInTheDocument()
    })

    it('without the payment details it says "this payment"', () => {
        mockReceipt = null
        mockFlow = { paymentStatus: 'processing', paymentNeedsSupport: false, paidTo: '', currency: null }
        renderWithIntl(<QrPayStatusView />)
        expect(
            screen.getByText("This payment is confirming. Don't pay again: if it fails, the money comes back.")
        ).toBeInTheDocument()
    })
})

// Chip, ui#4533: Avenia's refunding maps to the refunded card while the money still moves
describe('QrPayStatusView while a refund is still returning', () => {
    it('says the money is on its way back, not that it is back', () => {
        mockReceipt = null
        mockFlow = {
            paymentStatus: 'refunded',
            paymentNeedsSupport: false,
            refundReturning: true,
            paidTo: 'PADARIA CENTRAL',
            paidLocalAmount: '55',
            currency: { code: 'BRL', symbol: 'BRL', price: 5.5 },
        }
        renderWithIntl(<QrPayStatusView />)
        expect(
            screen.getByText("R$55 to PADARIA CENTRAL didn't go through. The money is on its way back to your balance.")
        ).toBeInTheDocument()
        expect(screen.queryByText(/is back in your balance/)).not.toBeInTheDocument()
    })
})
