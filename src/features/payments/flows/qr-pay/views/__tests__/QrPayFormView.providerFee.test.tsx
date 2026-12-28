/** @jest-environment jsdom */
import { act, fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import { PROVIDERS } from '@/constants/providers.consts'

// general.utils reaches the viem clients, whose RPC-ranking timers keep the worker alive
jest.mock('@/app/actions/clients', () => ({}))
jest.mock('@/app/actions/increase-limits', () => ({ initiateIncreaseLimits: jest.fn() }))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Kyc/SumsubKycWrapper', () => ({ SumsubKycWrapper: () => null }))
jest.mock('@/features/paperwork-verification/analytics', () => ({
    KycControlFlowProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
jest.mock('@/hooks/useSumsubActionFlow', () => ({
    useSumsubActionFlow: () => ({ showWrapper: false, isLoading: false, handleInitiate: jest.fn() }),
}))
jest.mock('@/hooks/useLimits', () => ({ useLimits: () => ({ mantecaLimits: null, refetch: jest.fn() }) }))
jest.mock('@/features/verification/verificationDrawerParams', () => ({
    useVerificationDrawer: () => ({ openLimitIncrease: jest.fn() }),
}))
jest.mock('@/features/limits/hooks/useLimitsValidation', () => ({
    useLimitsValidation: () => ({ isBlocking: false, currency: 'BRL' }),
}))
jest.mock('@/features/limits/utils', () => ({
    overLimitAction: jest.requireActual('@/features/limits/utils').overLimitAction,
    getLimitsWarningCardProps: () => null,
    isBrUserEligibleForLimitIncrease: () => false,
}))
jest.mock('@/hooks/useCardMarkupRate', () => ({
    useCardMarkupRate: () => ({ data: { rate: 0.05, source: 'static' } }),
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: jest.fn() }),
    useModalsContextOptional: () => null,
}))
jest.mock('@/components/Provider/ProviderHelp', () => ({
    ProviderHelp: ({ providerId }: { providerId: string }) => <span>help {providerId}</span>,
}))
const mockOpenAddMoney = jest.fn()
let mockBankSent: { usd: number | null } | undefined
let mockProviderFee: string | null | undefined = undefined
let mockShownRate: number | null = null
let mockHideRate = false
let mockConversionPending = false
let mockBalanceErrorMessage: string | null = null
let mockIsShortOfBalance = false
let mockIsLoading = false
let mockIsBlockingError = false
const mockPayQR = jest.fn<Promise<string | undefined>, []>(async () => undefined)
const mockPayAgain = jest.fn()
let mockPaymentLock: Record<string, unknown> | null = null
jest.mock('../../QrPayFlowContext', () => ({
    useQrPayFlow: () => ({
        qrPayment: null,
        merchantName: 'Ana Souza',
        merchantTaxId: null,
        recipientBankName: 'Banco Inter',
        providerFee: mockProviderFee,
        shownRate: mockShownRate,
        hideRate: mockHideRate,
        conversionPending: mockConversionPending,
        providerId: 'manteca-br',
        amountFixed: true,
        pixKeyLabel: '11144477735',
        pixKeyOwner: { name: 'Ana Souza', legalIdMasked: null },
        isAwaitingPixKeyOwner: false,
        pixKeySave: {
            isOffered: true,
            savedName: null,
            checked: true,
            nickname: 'Ana Souza',
            setChecked: jest.fn(),
            setNickname: jest.fn(),
            blocksPay: false,
            saveAfterPayment: jest.fn(),
        },
        methodIcon: '/pix.svg',
        currency: { code: 'BRL', symbol: 'R$', price: 5.4 },
        currencyAmount: '100',
        amount: '18.52',
        setAmount: jest.fn(),
        usdAmount: '18.52',
        errorMessage: null,
        errorInitiatingPayment: null,
        isBlockingError: mockIsBlockingError,
        balanceErrorMessage: mockBalanceErrorMessage,
        isShortOfBalance: mockIsShortOfBalance,
        addMoney: {
            gapUsd: 6.9,
            open: mockOpenAddMoney,
            bankSent: mockBankSent,
            drawer: <div data-testid="add-money-drawer" />,
        },
        rateUnavailable: false,
        retryRate: jest.fn(),
        shouldBlockPay: false,
        isLoading: mockIsLoading,
        loadingState: mockIsLoading ? 'Approve transaction' : 'Idle',
        quoteUpdatedNotice: null,
        isQuoteRecovering: false,
        amountInputRevision: 0,
        payQR: mockPayQR,
        payAgain: mockPayAgain,
        paymentLock: mockPaymentLock,
        handleCurrencyAmountChange: jest.fn(),
        balance: 100_000_000n,
    }),
}))

import { QrPayFormView } from '../QrPayFormView'

describe('QrPayFormView', () => {
    beforeEach(() => {
        mockProviderFee = undefined
        mockShownRate = null
        mockHideRate = false
        mockConversionPending = false
        mockBalanceErrorMessage = null
        mockIsShortOfBalance = false
        mockIsLoading = false
        mockIsBlockingError = false
        mockOpenAddMoney.mockClear()
        mockBankSent = undefined
        mockPayQR.mockClear()
        mockPayAgain.mockClear()
        mockPaymentLock = null
    })

    // the shared form (ruling 2026-11-12): the look the Pix withdrawal copies
    it('leads with Paying, the holder, their CPF and bank; offers to save the key; shows the rate, the sponsored Peanut fee and the provider, and no saving against a card for BRL', () => {
        renderWithIntl(<QrPayFormView />)
        expect(screen.getByText(en.qrPay.youArePaying)).toBeInTheDocument()
        expect(screen.getByText('Ana Souza')).toBeInTheDocument()
        expect(screen.getByText('CPF 111.444.777-35')).toBeInTheDocument()
        expect(screen.getByText('Banco Inter')).toBeInTheDocument()
        expect(screen.getByText(en.global.savedAddresses.savePrompt)).toBeInTheDocument()
        expect(screen.getByText('1 USD = 5.40 BRL')).toBeInTheDocument()
        // BRL has no card comparison, even when a backend still publishes a rate (pricing.md B-4)
        expect(screen.queryByText(en.qrPay.info.saveVsCard)).toBeNull()
        expect(screen.queryByText('~$0.93')).toBeNull()
        expect(screen.queryByText(en.common.sponsoredByPeanut)).toBeNull()
        expect(screen.getByText(PROVIDERS['manteca-br'].brand)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: en.navigation.pay })).toBeEnabled()
    })

    it('shows no provider fee row: the Manteca lock carries no flat fee', () => {
        renderWithIntl(<QrPayFormView />)
        expect(screen.queryByText(en.pix.withdraw.fee)).toBeNull()
    })

    it('shows the provider fee row when the quote carries one', () => {
        mockProviderFee = 'R$0.75'
        renderWithIntl(<QrPayFormView />)
        expect(screen.getByText(en.pix.withdraw.fee)).toBeInTheDocument()
        expect(screen.getByText('R$0.75')).toBeInTheDocument()
    })

    // Avenia: the rate the flow names (variable fees inside, TASK-24967), never the field's price
    it('prints the rate the flow names over the field’s price', () => {
        mockShownRate = 5.796567
        mockProviderFee = 'R$0.75'
        renderWithIntl(<QrPayFormView />)
        expect(screen.getByText('1 USD = 5.80 BRL')).toBeInTheDocument()
        expect(screen.queryByText('1 USD = 5.40 BRL')).toBeNull()
        expect(screen.getByText('R$0.75')).toBeInTheDocument()
    })

    // Aleks, 2026-12-08: while the reais typed are reviewed, no earlier figure stands for them
    it('loads the conversion, the rate and the fee while the reais typed are reviewed', () => {
        mockConversionPending = true
        // no review of the typed reais yet: the flow hides no row while it loads
        mockHideRate = true
        mockProviderFee = null
        renderWithIntl(<QrPayFormView />)
        expect(screen.getByText(en.qrPay.info.exchangeRate)).toBeInTheDocument()
        expect(screen.getByText(en.pix.withdraw.fee)).toBeInTheDocument()
        expect(screen.queryByText(/^1 USD =/)).toBeNull()
        expect(screen.queryByText(/≈/)).toBeNull()
    })

    it('shows no rate row where the flow hides it, and never falls back to the field’s price', () => {
        mockHideRate = true
        renderWithIntl(<QrPayFormView />)
        expect(screen.queryByText(en.qrPay.info.exchangeRate)).toBeNull()
        expect(screen.queryByText(/^1 USD =/)).toBeNull()
    })

    // TASK-25444, then TASK-25467: a short balance adds the gap in place, in the drawer, and keeps the error
    it('offers "Add $X" in place of Pay when the balance is short; it opens the add-money drawer', () => {
        mockBalanceErrorMessage = en.errors.notEnoughBalanceAddFunds
        mockIsShortOfBalance = true
        renderWithIntl(<QrPayFormView />)
        expect(screen.getByText(en.errors.notEnoughBalanceAddFunds)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: en.navigation.pay })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Add $6.90' }))
        expect(mockOpenAddMoney).toHaveBeenCalledTimes(1)
        expect(screen.getByTestId('add-money-drawer')).toBeInTheDocument()
    })

    it('"I\'ve sent the transfer": the note and a waiting Pay replace the error and "Add $X"', () => {
        mockBalanceErrorMessage = en.errors.notEnoughBalanceAddFunds
        mockIsShortOfBalance = true
        mockBankSent = { usd: 6.9 }
        renderWithIntl(<QrPayFormView />)
        expect(screen.getByTestId('qr-pay-add-money-bank-sent')).toHaveTextContent('$6.90 transfer')
        expect(screen.queryByText(en.errors.notEnoughBalanceAddFunds)).toBeNull()
        expect(screen.queryByRole('button', { name: 'Add $6.90' })).toBeNull()
        expect(screen.getByRole('button', { name: en.navigation.pay })).toBeDisabled()
        fireEvent.click(screen.getByText(en.addMoney.anotherWay))
        expect(mockOpenAddMoney).toHaveBeenCalledTimes(1)
    })

    it('keeps the in-flight Pay button while a payment is loading, even if the balance reads short', () => {
        mockBalanceErrorMessage = en.errors.notEnoughBalanceAddFunds
        mockIsShortOfBalance = true
        mockIsLoading = true
        renderWithIntl(<QrPayFormView />)
        expect(screen.queryByRole('button', { name: 'Add $6.90' })).toBeNull()
        expect(screen.getByTestId('qr-pay-confirm')).toBeInTheDocument()
    })

    it('keeps the disabled Pay when something other than the balance blocks it: adding money would not unblock it', () => {
        mockBalanceErrorMessage = en.errors.notEnoughBalanceAddFunds
        mockIsShortOfBalance = true
        mockIsBlockingError = true
        renderWithIntl(<QrPayFormView />)
        expect(screen.queryByRole('button', { name: 'Add $6.90' })).toBeNull()
        expect(screen.getByRole('button', { name: en.navigation.pay })).toBeDisabled()
    })

    // Release 172: a payment to this payee the provider is still confirming. Pay checks the lock it
    // signs (useQrPayFlow) and answers ASKS_REPEAT; the form then asks.
    describe('a payment to the same payee still confirming', () => {
        const unsettledPayeePayment = {
            intentId: 'qr-1',
            amount: '21.00',
            currency: 'BRL',
            createdAt: '2026-12-06T07:23:46.000Z',
        }

        it('Pay that goes through asks nothing', async () => {
            renderWithIntl(<QrPayFormView />)
            await act(async () => fireEvent.click(screen.getByTestId('qr-pay-confirm')))
            expect(mockPayQR).toHaveBeenCalledTimes(1)
            expect(screen.queryByText(en.qrPay.repeatPayee.title)).not.toBeInTheDocument()
        })

        it('Pay that stops to ask names the open payment, and Pay again pays once', async () => {
            mockPaymentLock = { unsettledPayeePayment }
            mockPayQR.mockResolvedValueOnce('asks-repeat')
            renderWithIntl(<QrPayFormView />)

            await act(async () => fireEvent.click(screen.getByTestId('qr-pay-confirm')))
            expect(screen.getByText(en.qrPay.repeatPayee.title)).toBeInTheDocument()
            expect(screen.getByText(/Your R\$21 payment to this merchant/)).toBeInTheDocument()
            expect(mockPayAgain).not.toHaveBeenCalled()

            fireEvent.click(screen.getByTestId('qr-pay-repeat-confirm'))
            expect(mockPayAgain).toHaveBeenCalledTimes(1)
        })

        it('Cancel closes the question and pays nothing', async () => {
            mockPaymentLock = { unsettledPayeePayment }
            mockPayQR.mockResolvedValueOnce('asks-repeat')
            renderWithIntl(<QrPayFormView />)

            await act(async () => fireEvent.click(screen.getByTestId('qr-pay-confirm')))
            fireEvent.click(screen.getByTestId('qr-pay-repeat-cancel'))
            expect(mockPayAgain).not.toHaveBeenCalled()
        })
    })
})
