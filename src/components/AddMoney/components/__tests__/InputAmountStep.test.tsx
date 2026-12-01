/**
 * InputAmountStep — the optional button label (TASK-25101).
 * The ARS flow names the next step on the button; every other flow keeps "Continue".
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import InputAmountStep from '../InputAmountStep'
import { useCurrency } from '@/hooks/useCurrency'

const mockGetPrices = jest.fn()
jest.mock('@/services/manteca', () => ({ mantecaApi: { getPrices: (...args: unknown[]) => mockGetPrices(...args) } }))
jest.mock('@/utils/sentry-lazy', () => ({ withScope: jest.fn(), captureException: jest.fn() }))
const mockScrollClearOfBottomNav = jest.fn()
jest.mock('@/utils/bottom-nav-clearance.utils', () => ({
    scrollClearOfBottomNav: (element: HTMLElement | null) => mockScrollClearOfBottomNav(element),
}))

jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Global/AmountInput', () => ({ __esModule: true, default: () => <input aria-label="amount" /> }))

const renderStep = (props: { submitLabel?: string; error?: string | null } = {}) => {
    const onSubmit = jest.fn()
    render(
        <InputAmountStep
            tokenAmount="10000"
            setTokenAmount={jest.fn()}
            onSubmit={onSubmit}
            isLoading={false}
            error={null}
            setCurrencyAmount={jest.fn()}
            limitsCurrency="USD"
            onBack={jest.fn()}
            {...props}
        />,
        { wrapper: IntlWrapper }
    )
    return onSubmit
}

test('submits from the renamed button', () => {
    const onSubmit = renderStep({ submitLabel: en.addMoney.manteca.seeTransferDetails })

    fireEvent.click(screen.getByRole('button', { name: en.addMoney.manteca.seeTransferDetails }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
})

test('without a label the step keeps Continue', () => {
    renderStep()

    expect(screen.getByTestId('deposit-amount-continue')).toHaveTextContent(en.common.continue)
})

// Release 171 chaos test: a failed deposit request (500, 502, 401, offline, timeout) left the
// button disabled for good, because only a new tap cleared the error the button was waiting on.
test('a failed request shows its error and leaves the button on, so the tap is the retry', () => {
    const onSubmit = renderStep({ error: en.errors.networkBusyTimeout })

    expect(screen.getByTestId('error-alert')).toHaveTextContent(en.errors.networkBusyTimeout)
    const button = screen.getByTestId('deposit-amount-continue')
    expect(button).toBeEnabled()
    fireEvent.click(button)
    expect(onSubmit).toHaveBeenCalledTimes(1)
})

// TASK-25084: on a 320×568 phone the error under Continue landed half behind the bottom nav.
test('a flow error that appears after the tap is scrolled clear of the bottom nav', () => {
    mockScrollClearOfBottomNav.mockClear()
    const step = (error: string | null) => (
        <InputAmountStep
            tokenAmount="10000"
            setTokenAmount={jest.fn()}
            onSubmit={jest.fn()}
            isLoading={false}
            error={error}
            setCurrencyAmount={jest.fn()}
            limitsCurrency="USD"
            onBack={jest.fn()}
        />
    )
    const { rerender } = render(step(null), { wrapper: IntlWrapper })
    expect(mockScrollClearOfBottomNav).not.toHaveBeenCalled()

    rerender(step(en.errors.networkBusyTimeout))
    expect(mockScrollClearOfBottomNav).toHaveBeenCalledTimes(1)
    expect(mockScrollClearOfBottomNav.mock.calls[0][0]).toContainElement(screen.getByTestId('error-alert'))
})

// PEANUT-UI-V2X: a malformed /manteca/prices body is a handled "no rate": the
// real rate hook over it shows the retry and keeps Continue disabled.
test.each([
    ['null', null],
    ['an empty object', {}],
])('a Manteca price body of %s shows the rate retry, not a crash', async (_, body) => {
    mockGetPrices.mockResolvedValue(body)
    function ArsAmountStep() {
        const currencyData = useCurrency('ARS')
        return (
            <InputAmountStep
                tokenAmount="10000"
                setTokenAmount={jest.fn()}
                onSubmit={jest.fn()}
                isLoading={false}
                error={null}
                currencyData={currencyData}
                setCurrencyAmount={jest.fn()}
                limitsCurrency="ARS"
                onBack={jest.fn()}
            />
        )
    }
    render(<ArsAmountStep />, { wrapper: IntlWrapper })

    expect(await screen.findByText(en.errors.rateUnavailable)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.common.retry })).toBeInTheDocument()
    expect(screen.getByTestId('deposit-amount-continue')).toBeDisabled()
})
