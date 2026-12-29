/**
 * A request in a currency with no minor unit (COP, CLP, PYG) must never carry
 * decimals: the API refuses it ("at most 0 decimals"), so the requester was
 * stuck on a figure the app itself produced (TASK-25546, TASK-25554). The real
 * amount field runs here; only the hook is mocked.
 */
import { IntlWrapper } from '@/test-utils/intl'
import { fireEvent, render, screen } from '@testing-library/react'

jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/PeanutActionCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/QRCodeWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/ShareButton', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))
jest.mock('@/utils/confetti', () => ({ shootDoubleStarConfetti: jest.fn() }))
jest.mock('@/components/Request/useRequestBack', () => ({
    useRequestBack: () => jest.fn(),
    useRequestOrigin: () => '/home',
}))
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({ useDepositAccountsEnabled: () => false }))
jest.mock('../RequestFulfillmentNotice', () => ({ RequestFulfillmentNotice: () => null }))

let mockHook: Record<string, unknown>
jest.mock('../useCreateRequestLink', () => ({ useCreateRequestLink: () => mockHook }))

import { CreateRequestLinkView } from '../Create.request.link.view'

const handleAmountInputChange = jest.fn()

const renderCop = () => {
    mockHook = {
        requestAmount: '',
        currency: 'COP',
        accountCurrencies: [],
        // pesos per dollar, the rate from the 29 Nov report
        exchangeRate: 3464.48,
        attachmentOptions: { message: '', fileUrl: '', rawFile: undefined },
        errorState: { showError: false, errorMessage: '' },
        generatedLink: null,
        requestId: null,
        isCreatingLink: false,
        isUpdatingRequest: false,
        qrCodeLink: 'https://peanut.me/send/kush',
        bankInstructionsShared: false,
        setBankInstructionsShared: jest.fn(),
        handleAmountInputChange,
        handleCurrencyChange: jest.fn(),
        handleAttachmentOptionsChange: jest.fn(),
        handleTokenAmountSubmit: jest.fn(),
        generateLink: jest.fn(),
    }
    render(<CreateRequestLinkView />, { wrapper: IntlWrapper })
    return screen.getByTestId('amount-input') as HTMLInputElement
}
const lastSides = () => handleAmountInputChange.mock.lastCall?.[0]
const swap = () => fireEvent.click(screen.getByRole('button', { name: /switch currency/i }))

// Jest runs on Node, which says COP has no decimals. Chromium and WebKit say 2,
// so the tests answer as a browser does.
const resolvedOptions = Intl.NumberFormat.prototype.resolvedOptions
beforeAll(() => {
    jest.spyOn(Intl.NumberFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.NumberFormat) {
        const options = resolvedOptions.call(this)
        return options.currency === 'COP' ? { ...options, maximumFractionDigits: 2 } : options
    })
})
afterAll(() => jest.restoreAllMocks())

beforeEach(() => jest.clearAllMocks())

describe('CreateRequestLinkView — a currency with no minor unit', () => {
    it('drops the decimals a requester pastes in pesos', () => {
        const field = renderCop()
        // a peso field reads the Colombian way: the dot groups, the comma marks decimals
        fireEvent.change(field, { target: { value: '50000,50' } })
        expect(lastSides().primary).toBe('50000')

        fireEvent.blur(field)
        expect(field.value).toBe('50.000')
        expect(lastSides().primary).toBe('50000')
    })

    it('invites whole pesos in an empty field', () => {
        expect(renderCop().placeholder).toBe('0')
    })

    it('shows and sends whole pesos after the dollar toggle', () => {
        const field = renderCop()
        swap()
        fireEvent.change(field, { target: { value: '1' } })
        expect(lastSides().primary).not.toContain('.')

        swap()
        expect(field.value).not.toContain(',')
        expect(lastSides().primary).not.toContain('.')
        expect(lastSides().displayed).toBe(lastSides().primary)
    })
})
