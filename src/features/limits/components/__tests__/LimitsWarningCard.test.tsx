/**
 * The limit warning of the amount screens (add money, withdraw, QR payments). It says what is left and
 * offers support; it never leads to the old "Payment limits" page (Aleks, 30 Nov 2026: "we should never
 * ever redirect to that page").
 */
/** @jest-environment jsdom */
import React from 'react'
import { render, screen } from '@testing-library/react'
import LimitsWarningCard from '../LimitsWarningCard'

jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => <div data-testid="mascot" /> }))
jest.mock('next-intl', () => ({
    useTranslations: (namespace: string) => (key: string, values?: { amount?: string }) =>
        `${namespace}.${key}${values?.amount ? ` ${values.amount}` : ''}`,
}))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: jest.fn() }),
    useModalsContextOptional: () => null,
}))
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))

describe('LimitsWarningCard', () => {
    test.each(['error', 'attention'] as const)('a %s card has no link to the old Payment limits page', (type) => {
        render(
            <LimitsWarningCard
                type={type}
                title="This amount exceeds the limit"
                items={[
                    {
                        text: 'You can withdraw up to $2,000.',
                        kind: 'limit-amount',
                        amount: '$2,000',
                        flowType: 'offramp',
                    },
                    { text: 'Limit resets in 3 days.', kind: 'reset-days', days: 3 },
                ]}
                showSupportLink
            />
        )

        expect(screen.getByText('limits.warningCard.withdrawUpTo $2,000')).toBeInTheDocument()
        expect(screen.getByText('limits.warningCard.resetsInDays')).toBeInTheDocument()
        expect(screen.queryByText(/checkLimits/)).not.toBeInTheDocument()
        expect(screen.queryByRole('link')).not.toBeInTheDocument()
        expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['limits.needHigherLimits'])
    })

    // the card sits between the amount and the button, so a mascot there breaks the screen (release 174 review)
    test('a blocking card shows no mascot', () => {
        render(<LimitsWarningCard type="error" title="This amount exceeds the limit" items={[]} />)
        expect(screen.queryByTestId('mascot')).not.toBeInTheDocument()
    })
})
