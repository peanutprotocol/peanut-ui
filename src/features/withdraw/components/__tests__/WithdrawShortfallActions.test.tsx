import { act, fireEvent, render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { WithdrawShortfallActions, type WithdrawShortfall } from '../WithdrawShortfallActions'

const shortfall = (over: Partial<WithdrawShortfall> = {}): WithdrawShortfall => ({
    gapUsd: 35.9,
    onAdd: jest.fn(),
    balanceUsd: 64.109,
    onWithdrawBalance: jest.fn(),
    bankSent: undefined,
    isFromSendFlow: false,
    drawer: <div data-testid="drawer" />,
    ...over,
})

const renderActions = (value?: WithdrawShortfall) =>
    render(
        <IntlWrapper>
            <WithdrawShortfallActions shortfall={value}>
                <button disabled>Continue</button>
            </WithdrawShortfallActions>
        </IntlWrapper>
    )

// TASK-25467, Kush 2026-11-27: the gap is the primary, the balance the secondary
describe('WithdrawShortfallActions', () => {
    test('no shortfall: the step keeps its own button', () => {
        renderActions()
        expect(screen.getByText('Continue')).toBeInTheDocument()
        expect(screen.queryByTestId('withdraw-add-money')).not.toBeInTheDocument()
    })

    test('short: "Add $X" first, then "Withdraw $<balance>" floored to the cent, in place of the button', () => {
        const value = shortfall()
        renderActions(value)
        const [primary, secondary] = screen.getAllByRole('button')
        expect(primary).toHaveTextContent('Add $35.90')
        expect(secondary).toHaveTextContent('Withdraw $64.10')
        expect(screen.queryByText('Continue')).not.toBeInTheDocument()
        expect(screen.getByTestId('drawer')).toBeInTheDocument()

        fireEvent.click(primary)
        fireEvent.click(secondary)
        expect(value.onAdd).toHaveBeenCalledTimes(1)
        expect(value.onWithdrawBalance).toHaveBeenCalledTimes(1)
    })

    test('from Send the secondary says send', () => {
        renderActions(shortfall({ isFromSendFlow: true }))
        expect(screen.getByTestId('withdraw-balance')).toHaveTextContent('Send $64.10')
    })

    test('an empty balance offers no secondary, and an unknown gap reads "Add money"', () => {
        renderActions(shortfall({ balanceUsd: 0.004, gapUsd: undefined }))
        expect(screen.queryByTestId('withdraw-balance')).not.toBeInTheDocument()
        expect(screen.getByTestId('withdraw-add-money')).toHaveTextContent('Add money')
    })

    test('a bank transfer on its way: the note, the step button back (off), and another way to add', () => {
        const value = shortfall({ bankSent: { usd: 35.9 } })
        renderActions(value)
        expect(screen.getByTestId('withdraw-add-money-bank-sent')).toHaveTextContent('$35.90 transfer')
        expect(screen.getByText('Continue')).toBeDisabled()
        expect(screen.queryByTestId('withdraw-add-money')).not.toBeInTheDocument()
        expect(screen.queryByTestId('withdraw-balance')).not.toBeInTheDocument()

        fireEvent.click(screen.getByTestId('withdraw-add-money-another-way'))
        expect(value.onAdd).toHaveBeenCalledTimes(1)
    })

    // Kush on TASK-25467: one tap fills the balance and moves on, through the step's own continue
    describe('"Withdraw $<balance>" continues in one tap', () => {
        const tree = (value: WithdrawShortfall | undefined, onContinue?: () => void) => (
            <IntlWrapper>
                <WithdrawShortfallActions shortfall={value} onContinue={onContinue}>
                    <button>Continue</button>
                </WithdrawShortfallActions>
            </IntlWrapper>
        )

        test('the step continues once the filled amount is no longer short, and only once', () => {
            const onContinue = jest.fn()
            const value = shortfall()
            const view = render(tree(value, onContinue))
            fireEvent.click(screen.getByTestId('withdraw-balance'))
            expect(value.onWithdrawBalance).toHaveBeenCalledTimes(1)
            // still short until the fill lands
            expect(onContinue).not.toHaveBeenCalled()

            view.rerender(tree(undefined, onContinue))
            expect(onContinue).toHaveBeenCalledTimes(1)
            view.rerender(tree(undefined, onContinue))
            expect(onContinue).toHaveBeenCalledTimes(1)
        })

        test('a review passes no continue: the tap only changes the amount', () => {
            const value = shortfall()
            const view = render(tree(value))
            fireEvent.click(screen.getByTestId('withdraw-balance'))
            view.rerender(tree(undefined))
            expect(value.onWithdrawBalance).toHaveBeenCalledTimes(1)
        })

        test('an amount still short after 2 s never continues later on a typed amount', () => {
            jest.useFakeTimers()
            try {
                const onContinue = jest.fn()
                const view = render(tree(shortfall(), onContinue))
                fireEvent.click(screen.getByTestId('withdraw-balance'))
                act(() => {
                    jest.advanceTimersByTime(2000)
                })
                view.rerender(tree(undefined, onContinue))
                expect(onContinue).not.toHaveBeenCalled()
            } finally {
                jest.useRealTimers()
            }
        })
    })
})
