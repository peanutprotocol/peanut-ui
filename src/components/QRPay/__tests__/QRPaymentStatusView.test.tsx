/**
 * @jest-environment jsdom
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { QRPaymentStatusView } from '../QRPaymentStatusView'

// NavHeader reads useAuth; stub it so the screen renders alone.
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { accounts: [] }, fetchUser: jest.fn() }),
}))
// PeanutMascot loads lottie-web, which needs a canvas jsdom does not have.
jest.mock('@/components/Global/PeanutMascot', () => ({
    __esModule: true,
    default: () => <div data-testid="peanut-mascot" />,
}))

const PAYMENT = { merchantName: 'PADARIA CENTRAL', amount: 'R$ 55', usdAmount: '$10' }
const result = en.qrPay.result

// TASK-24107: one status card per end state, the payment named in the body, no mascot while money is in doubt
describe('QRPaymentStatusView', () => {
    it.each([
        [
            'processing',
            result.processing.title,
            "R$ 55 to PADARIA CENTRAL is confirming. Don't pay again: if it fails, the money comes back.",
        ],
        ['refunded', result.refunded.title, "R$ 55 to PADARIA CENTRAL didn't go through. $10 is back in your balance."],
        [
            'failed',
            result.failed.title,
            "R$ 55 to PADARIA CENTRAL didn't go through. Check Activity before you pay again.",
        ],
        [
            'cancelled',
            result.cancelled.title,
            "R$ 55 to PADARIA CENTRAL didn't go through. Check Activity before you pay again.",
        ],
    ] as const)('%s names the payment and sends the payer to Activity', (status, title, body) => {
        const onViewActivity = jest.fn()
        renderWithIntl(<QRPaymentStatusView status={status} payment={PAYMENT} onViewActivity={onViewActivity} />)

        expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
        expect(screen.getByText(body)).toBeInTheDocument()
        expect(screen.queryByTestId('peanut-mascot')).not.toBeInTheDocument()
        expect(screen.queryByTestId('nav-back')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: result.viewActivity }))
        expect(onViewActivity).toHaveBeenCalledTimes(1)
    })

    it('without the payment, the body says "this payment"', () => {
        renderWithIntl(<QRPaymentStatusView status="refunded" payment={null} onViewActivity={jest.fn()} />)
        expect(screen.getByText(result.refunded.descriptionUnnamed)).toBeInTheDocument()
    })

    it('a payment a person at Peanut is looking at offers support in place of Activity', () => {
        const onContactSupport = jest.fn()
        renderWithIntl(
            <QRPaymentStatusView
                status="processing"
                payment={PAYMENT}
                onViewActivity={jest.fn()}
                onContactSupport={onContactSupport}
            />
        )
        expect(screen.queryByRole('button', { name: result.viewActivity })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: en.common.contactSupport }))
        expect(onContactSupport).toHaveBeenCalledTimes(1)
    })
})
