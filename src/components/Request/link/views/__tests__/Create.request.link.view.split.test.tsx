/**
 * CreateRequestLinkView — the people count on a request opened from "Split
 * this bill" (TASK-25900). The hook is mocked: its own suite covers the math
 * and the url state.
 */
import { IntlWrapper } from '@/test-utils/intl'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useEffect } from 'react'

jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/PeanutActionCard', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/QRCodeWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Request/useRequestBack', () => ({ useRequestBack: () => jest.fn() }))
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({ useDepositAccountsEnabled: () => false }))

const mockAmountInput = jest.fn()
let mockAmountInputMounts = 0
jest.mock('@/components/Global/AmountInput', () => ({
    __esModule: true,
    default: function MockAmountInput(props: unknown) {
        mockAmountInput(props)
        useEffect(() => {
            mockAmountInputMounts += 1
        }, [])
        return null
    },
}))

let mockHook: Record<string, unknown>
jest.mock('../useCreateRequestLink', () => ({ useCreateRequestLink: () => mockHook }))

import { CreateRequestLinkView } from '../Create.request.link.view'

const SPLIT = { people: 2, options: [2, 3, 4], billCents: 3000, shareCents: 1500 }

const renderView = (overrides: Record<string, unknown> = {}) => {
    mockHook = {
        requestAmount: '15',
        currency: 'USD',
        accountCurrencies: [],
        exchangeRate: 0,
        attachmentOptions: { message: '', fileUrl: '', rawFile: undefined },
        errorState: { showError: false, errorMessage: '' },
        generatedLink: null,
        requestId: null,
        isCreatingLink: false,
        isUpdatingRequest: false,
        qrCodeLink: 'https://peanut.me/send/kush',
        bankInstructionsShared: false,
        split: SPLIT,
        setBankInstructionsShared: jest.fn(),
        handleAmountInputChange: jest.fn(),
        handleAmountTyped: jest.fn(),
        handleSplitPeopleChange: jest.fn(),
        handleCurrencyChange: jest.fn(),
        handleAttachmentOptionsChange: jest.fn(),
        handleTokenAmountSubmit: jest.fn(),
        generateLink: jest.fn(),
        ...overrides,
    }
    return render(<CreateRequestLinkView />, { wrapper: IntlWrapper })
}
const amountInputProps = () => mockAmountInput.mock.calls.at(-1)![0]

beforeEach(() => {
    jest.clearAllMocks()
    mockAmountInputMounts = 0
})

describe('CreateRequestLinkView — split this bill', () => {
    it('shows the count above the amount the split starts at', () => {
        renderView()

        expect(screen.getByRole('button', { name: 'Split between: 2 people' })).toBeInTheDocument()
        expect(amountInputProps().initialAmount).toBe('15')
    })

    it('shows no count on a request that is not a split', () => {
        renderView({ split: null })
        expect(screen.queryByText('Split between')).not.toBeInTheDocument()
    })

    it('locks the count while the request is being created', () => {
        renderView({ isCreatingLink: true })
        expect(screen.getByRole('button', { name: 'Split between: 2 people' })).toBeDisabled()
    })

    it('tells the hook when the requester types an amount', () => {
        const handleAmountTyped = jest.fn()
        renderView({ handleAmountTyped })

        amountInputProps().onAmountTyped('$')
        expect(handleAmountTyped).toHaveBeenCalledTimes(1)
    })

    // the field stops taking initialAmount once typed in, so a pick remounts it
    it('a picked count reaches the hook and starts the amount field again', async () => {
        const handleSplitPeopleChange = jest.fn()
        renderView({ handleSplitPeopleChange })
        expect(mockAmountInputMounts).toBe(1)

        fireEvent.click(screen.getByRole('button', { name: 'Split between: 2 people' }))
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: '3 people' }))
        })

        expect(handleSplitPeopleChange).toHaveBeenCalledWith(3)
        expect(mockAmountInputMounts).toBe(2)
    })
})
