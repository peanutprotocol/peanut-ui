/**
 * Pins the slider as the request payer's screen uses it (ContributePotInputView).
 * Recorded before the split-bill options were added to the shared slider
 * (TASK-25900): with none of them passed, the markup and the steps are the same.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import AmountInput from '..'

const setAmount = jest.fn()
const renderPayer = () =>
    renderWithIntl(
        <AmountInput
            initialAmount=""
            setPrimaryAmount={setAmount}
            walletBalance="1,250.75"
            balanceFillAmount={1250.75}
            hideBalance={false}
            hideCurrencyToggle
            showSlider
            maxAmount={58.51}
            defaultSliderValue={69.48}
            defaultSliderSuggestedAmount={40.65}
        />
    )
const slider = () => screen.getByRole('slider')

beforeEach(() => setAmount.mockClear())

test('the markup of the slider', () => {
    const { container } = renderPayer()
    expect(container.querySelector('[data-slot="slider"]')!.parentElement).toMatchSnapshot()
})

test('the range, the snaps and the amounts they give', () => {
    renderPayer()
    expect(slider()).toHaveAttribute('aria-valuemax', '120')
    const press = (key: string) => fireEvent.keyDown(slider(), { key })
    const seen: (string | null)[] = []
    for (const key of [
        'Home',
        'ArrowRight',
        'PageUp',
        'PageUp',
        'PageUp',
        'PageUp',
        'ArrowRight',
        'End',
        'ArrowLeft',
    ]) {
        press(key)
        seen.push(`${key} ${slider().getAttribute('aria-valuenow')} ${setAmount.mock.lastCall![0]}`)
    }
    expect(seen).toMatchSnapshot()
})
