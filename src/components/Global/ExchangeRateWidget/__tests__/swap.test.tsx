/**
 * Swap moves the bottom amount to the top field, and the top field is then the
 * one the user's amount lives in (TASK-22948). The hook used to keep the bottom
 * field as the edited one, so the new rate rewrote the top amount from the old
 * figure: a number the user never typed.
 *
 * Runs the real `useExchangeRate`; only the rate request is faked.
 */
import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import ExchangeRateWidget from '../index'

jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: any) => <img {...props} alt={props.alt} />,
}))

jest.mock('@/utils/fx.utils', () => ({
    ...jest.requireActual('@/utils/fx.utils'),
    fetchDisplayRate: async (from: string, to: string) => {
        if (from === 'COP') return 0.00025
        if (to === 'COP') return 4000
        return from === 'USD' ? 0.5 : 2
    },
}))

// [top field, bottom field]
const amounts = () => screen.getAllByRole('spinbutton').map((input) => (input as HTMLInputElement).value)
const topField = () => screen.getAllByRole('spinbutton')[0]
const bottomField = () => screen.getAllByRole('spinbutton')[1]
const swap = () => fireEvent.click(screen.getByRole('button', { name: 'Swap currencies' }))
// past the hook's 500ms debounce and the widget's own
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 1200)))

const renderWidget = async (from = 'USD', to = 'EUR', quoted = '5.00') => {
    render(
        <QueryClientProvider client={new QueryClient()}>
            <NuqsTestingAdapter hasMemory searchParams={{ from, to, amount: '10' }}>
                <ExchangeRateWidget ctaLabel="Go" ctaIcon="arrow-down" ctaAction={jest.fn()} />
            </NuqsTestingAdapter>
        </QueryClientProvider>
    )
    await waitFor(() => expect(amounts()).toEqual(['10', quoted]))
}

describe('ExchangeRateWidget swap', () => {
    it('keeps the amount typed in the bottom field once the new rate lands', async () => {
        await renderWidget()
        fireEvent.change(bottomField(), { target: { value: '100' } })
        await settle()
        expect(amounts()).toEqual(['200', '100'])

        swap()
        await settle()

        expect(amounts()).toEqual(['100', '200.00'])
    })

    it('moves the bottom amount to the top after a top-field edit', async () => {
        await renderWidget()
        fireEvent.change(topField(), { target: { value: '40' } })
        await settle()
        expect(amounts()).toEqual(['40', '20.00'])

        swap()
        await settle()

        expect(amounts()).toEqual(['20', '40.00'])
    })

    it('keeps the top amount when the bottom field is empty at the swap', async () => {
        await renderWidget()
        fireEvent.change(bottomField(), { target: { value: '100' } })
        await settle()
        fireEvent.change(bottomField(), { target: { value: '' } })

        swap()
        await settle()

        expect(amounts()).toEqual(['200', '400.00'])
    })

    // 10 COP quotes as 0.0025 USD, which rounds to nothing: there is no amount to move up
    it('keeps the top amount when the bottom amount rounds to zero', async () => {
        await renderWidget('COP', 'USD', '0.00')

        swap()
        await settle()

        expect(amounts()).toEqual(['10', '40000.00'])
    })
})
