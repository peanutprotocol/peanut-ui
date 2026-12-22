import type { ReactNode } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { FreelancerSalaryCalculator } from '../FreelancerSalaryCalculator'
import { FREELANCER_CALCULATOR_COPY } from '../toolsCopy'

jest.mock('@/components/Marketing/ProductSplitHero', () => ({
    ProductSplitHero: ({ lead, tool }: { lead: string; tool: ReactNode }) => (
        <div>
            <p>{lead}</p>
            {tool}
        </div>
    ),
}))
jest.mock('@/components/Marketing/StarLp/StarLpCta', () => ({
    StarLpCta: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))

const RATES = { ARS: 1400, BRL: 5.5, EUR: 0.92 }

describe('FreelancerSalaryCalculator decimal-comma input', () => {
    it.each(['pt-br', 'es-ar'] as const)('interprets 3000,50 as $3,000.50 (not $300,050.00) on %s', (locale) => {
        const copy = FREELANCER_CALCULATOR_COPY[locale]
        const { container } = render(
            <NuqsTestingAdapter>
                <FreelancerSalaryCalculator locale={locale} rates={RATES} fallbackRates={RATES} />
            </NuqsTestingAdapter>
        )

        const input = screen.getByLabelText(copy.invoiceAriaLabel)
        fireEvent.change(input, { target: { value: '3000,50' } })

        expect(input).toHaveValue('3000,50')
        expect(container).toHaveTextContent('$3,000.50')
        expect(container).not.toHaveTextContent('$300,050.00')
    })

    it('preserves sequential keystrokes for grouped 1.234.567,89 on pt-br', () => {
        const copy = FREELANCER_CALCULATOR_COPY['pt-br']
        const { container } = render(
            <NuqsTestingAdapter>
                <FreelancerSalaryCalculator locale="pt-br" rates={RATES} fallbackRates={RATES} />
            </NuqsTestingAdapter>
        )

        const input = screen.getByLabelText(copy.invoiceAriaLabel)
        for (const step of [
            '1',
            '1.',
            '1.2',
            '1.23',
            '1.234',
            '1.234.',
            '1.234.5',
            '1.234.56',
            '1.234.567',
            '1.234.567,',
            '1.234.567,8',
            '1.234.567,89',
        ]) {
            fireEvent.change(input, { target: { value: step } })
        }

        expect(input).toHaveValue('1.234.567,89')
        expect(container).toHaveTextContent('$1,234,567.89')
    })
})
