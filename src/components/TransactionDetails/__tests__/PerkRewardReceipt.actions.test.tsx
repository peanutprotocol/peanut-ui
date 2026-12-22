import React from 'react'
import { render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import type { TransactionDetails } from '../transactionTransformer'
import { PerkRewardReceipt } from '../provider-receipts/PerkRewardReceipt'

describe('PerkRewardReceipt actions', () => {
    test('renders the common receipt action stack for perk rewards', () => {
        const transaction = {
            id: 'perk-1',
            date: '2026-09-12T11:21:00.000Z',
            status: 'completed',
            extraDataForDrawer: { kind: 'PERK_REWARD' },
        } as unknown as TransactionDetails

        render(
            <IntlWrapper>
                <PerkRewardReceipt
                    transaction={transaction}
                    perkRewardData={{ reason: 'Cashback reward', discountPercentage: 2 }}
                    amountDisplay="$2.00"
                    actions={<div data-testid="receipt-actions" />}
                />
            </IntlWrapper>
        )

        expect(screen.getByTestId('receipt-actions')).toBeInTheDocument()
        expect(screen.getByText('Sep 12, 2026')).toBeInTheDocument()
        expect(screen.getByText('11:21')).toBeInTheDocument()
    })
})

describe('PerkRewardReceipt status badge', () => {
    const renderWithStatus = (status: string) =>
        render(
            <IntlWrapper>
                <PerkRewardReceipt
                    transaction={
                        {
                            id: 'perk-1',
                            date: '2026-09-12T11:21:00.000Z',
                            status,
                            extraDataForDrawer: { kind: 'PERK_REWARD' },
                        } as unknown as TransactionDetails
                    }
                    perkRewardData={{ reason: 'Cashback reward', discountPercentage: 2 }}
                    amountDisplay="$2.00"
                    actions={null}
                />
            </IntlWrapper>
        )

    // design.md badges: in progress on our side is processing (info blue), not attention yellow
    test.each(['pending', 'processing'])('a %s reward reads Processing in info blue', (status) => {
        renderWithStatus(status)
        expect(screen.getByText('Processing')).toHaveClass('bg-background-badge-info')
    })

    test('a failed reward reads in error red', () => {
        renderWithStatus('failed')
        expect(screen.getByText('Failed')).toHaveClass('bg-background-badge-error')
    })

    test('a completed reward shows no badge', () => {
        renderWithStatus('completed')
        expect(screen.queryByText('Completed')).not.toBeInTheDocument()
    })

    // QA 2026-09-25: the reward star sat on green; rewards are the star on yellow
    test('the head draws the rewards star on yellow', () => {
        const { container } = renderWithStatus('completed')
        const bubble = container.querySelector('.rounded-full')
        expect(bubble).toHaveClass('bg-background-icon-bubble-yellow')
        expect(bubble?.querySelector('img')).toBeInTheDocument()
    })
})

// decision D12: the old invite line promised rewards as friends pay and is gone
describe('PerkRewardReceipt invite line', () => {
    const LINE = 'Invite friends and earn rewards when they pay with the Peanut Card or QR.'
    const renderReceipt = () =>
        render(
            <IntlWrapper>
                <PerkRewardReceipt
                    transaction={
                        {
                            id: 'perk-1',
                            date: '2026-09-12T11:21:00.000Z',
                            status: 'completed',
                            extraDataForDrawer: { kind: 'PERK_REWARD' },
                        } as unknown as TransactionDetails
                    }
                    perkRewardData={{ reason: 'Cashback reward', discountPercentage: 2 }}
                    amountDisplay="$2.00"
                    actions={null}
                />
            </IntlWrapper>
        )

    test('never renders the old rewards promise line', () => {
        renderReceipt()
        expect(screen.queryByText(LINE)).not.toBeInTheDocument()
        expect(document.body.textContent).not.toMatch(/earn/i)
        expect(screen.getByText('Peanut reward')).toBeInTheDocument()
    })
})

// TASK-25833: a Rewards payback has no reason text, so its receipt shows the date alone
describe('PerkRewardReceipt for a Rewards payback', () => {
    const renderReceipt = (perkRewardData?: { reason: string; discountPercentage: number }) =>
        render(
            <IntlWrapper>
                <PerkRewardReceipt
                    transaction={
                        {
                            id: 'payback-1',
                            date: '2026-12-09T14:36:00.000Z',
                            status: 'completed',
                            extraDataForDrawer: { kind: 'REWARD_PAYOUT' },
                        } as unknown as TransactionDetails
                    }
                    perkRewardData={perkRewardData}
                    amountDisplay="+$0.89"
                    actions={null}
                />
            </IntlWrapper>
        )

    test('shows the star head and the Received row, with no Reason row', () => {
        renderReceipt()
        expect(screen.getByText('Peanut reward')).toBeInTheDocument()
        expect(screen.getByText('+$0.89')).toBeInTheDocument()
        expect(screen.getByText('Received')).toBeInTheDocument()
        expect(screen.queryByText('Reason')).not.toBeInTheDocument()
    })

    test('a perk keeps its Reason row', () => {
        renderReceipt({ reason: 'Cashback reward (payment: 0f3a-11)', discountPercentage: 2 })
        expect(screen.getByText('Reason')).toBeInTheDocument()
        expect(screen.getByText('Cashback reward')).toBeInTheDocument()
    })
})
