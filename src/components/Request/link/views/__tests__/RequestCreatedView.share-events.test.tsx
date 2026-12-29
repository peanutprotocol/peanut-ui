import { fireEvent, screen } from '@testing-library/react'
import posthog from 'posthog-js'
import { renderWithIntl } from '@/test-utils/intl'
import { RequestCreatedView } from '../RequestCreatedView'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/utils/confetti', () => ({ shootDoubleStarConfetti: jest.fn() }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/QRCodeWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('../RequestFulfillmentNotice', () => ({ RequestFulfillmentNotice: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: ({ onSuccess }: { onSuccess?: (channel: string) => void }) => (
        <button onClick={() => onSuccess?.('copy_link')}>share</button>
    ),
}))

const capture = posthog.capture as jest.Mock
const props = { source: 'request_link', link_type: 'payment_link' }
const renderView = () =>
    renderWithIntl(
        <RequestCreatedView
            requestId="request-1"
            generatedLink="https://peanut.me/request/pay?id=request-1"
            requestAmount="25"
            currency="USD"
            bankPayable={false}
            onDone={jest.fn()}
            doneGoesHome
        />
    )

beforeEach(() => capture.mockClear())

it('marks the created screen as a shown QR, once', () => {
    renderView()

    expect(capture).toHaveBeenCalledTimes(1)
    expect(capture).toHaveBeenCalledWith('referral_cta_shown', { ...props, channel: 'qr_shown' })
})

it('reports the share with its channel', () => {
    renderView()
    fireEvent.click(screen.getByRole('button', { name: 'share' }))

    expect(capture).toHaveBeenCalledWith('invite_link_shared', { ...props, channel: 'copy_link' })
})
