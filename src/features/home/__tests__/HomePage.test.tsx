/**
 * Home's CTA slot is the attention zone (features/attention): one card, the
 * manager's pick. The page only hands the slot over and tells the activity
 * feed whether to hide its empty state before activation.
 */
import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'

let mockFlow: {
    isOnboardingComplete: boolean
    isActivated: boolean
    isPageLoading?: boolean
    isIdentityVerified?: boolean
    userId?: string
    username?: string
    isBalanceSettled?: boolean
    showWrapped?: boolean
    isUserLive?: boolean
}
jest.mock('../useHomeFlow', () => ({
    useHomeFlow: () => ({
        isPageLoading: false,
        username: 'demo',
        totalBalance: 0n,
        onboarding: { addMoneyDone: false },
        isSpendableBalanceReady: true,
        isFetchingSpendableBalance: false,
        isSpendableBalanceStale: false,
        isIdentityVerified: false,
        isBalanceHidden: false,
        toggleBalanceVisibility: jest.fn(),
        ...mockFlow,
    }),
}))
jest.mock('@/features/add-money/useAddMoneyReadiness', () => ({
    useAddMoneyReadiness: () => ({ entry: 'picker', pickerMethods: [] }),
}))
jest.mock('../useHomeViewAnalytics', () => ({ useHomeViewAnalytics: () => {} }))
jest.mock('@/features/wrapped/useWrappedArrival', () => ({ useWrappedArrival: () => {} }))
const mockPreload = jest.fn()
jest.mock('@/features/wrapped/useWrappedPreload', () => ({
    useWrappedPreload: (ready: boolean) => mockPreload(ready),
}))
jest.mock('@/features/add-money/verified/useBankReadyReminder', () => ({ useBankReadyReminder: () => {} }))
jest.mock('@/features/attention/AttentionZone', () => ({ HomeAttention: () => <div>attention-zone</div> }))
const mockHistory = jest.fn()
jest.mock('@/components/Home/HomeHistory', () => ({
    __esModule: true,
    default: (props: { hideEmptyState: boolean }) => {
        mockHistory(props)
        return <input aria-label="Live Activity" />
    },
}))
jest.mock('../components/HomeActionDrawers', () => ({ HomeActionDrawers: () => null }))
jest.mock('../components/HomeModals', () => ({ HomeModals: () => null }))
const mockBalanceSection = jest.fn()
jest.mock('../views/BalanceSection', () => ({
    BalanceSection: (props: object) => {
        mockBalanceSection(props)
        return null
    },
}))
jest.mock('../views/HomeTopNav', () => ({ HomeTopNav: () => null }))
jest.mock('@/components/0_Bruddle/PageContainer', () => ({
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div>loading</div> }))

import { HomePage } from '../HomePage'

beforeEach(() => {
    mockHistory.mockClear()
    mockBalanceSection.mockClear()
})

it('renders the attention zone and hides the empty feed before activation', () => {
    mockFlow = { isOnboardingComplete: false, isActivated: false }
    render(<HomePage />)
    expect(screen.getByText('attention-zone')).toBeInTheDocument()
    expect(mockHistory).toHaveBeenCalledWith(expect.objectContaining({ hideEmptyState: true }))
})

it('shows the empty feed once onboarding is complete', () => {
    mockFlow = { isOnboardingComplete: true, isActivated: true }
    render(<HomePage />)
    expect(mockHistory).toHaveBeenCalledWith(expect.objectContaining({ hideEmptyState: false }))
})

it('drops the local Activity buffer on account change only', () => {
    mockFlow = { isOnboardingComplete: true, isActivated: true, userId: 'first' }
    const view = render(<HomePage />)
    const buffer = () => screen.getByLabelText('Live Activity')
    fireEvent.change(buffer(), { target: { value: 'deposit' } })
    mockFlow.username = 'renamed'
    view.rerender(<HomePage />)
    expect(buffer()).toHaveValue('deposit')
    mockFlow.userId = 'second'
    view.rerender(<HomePage />)
    expect(buffer()).toHaveValue('')
})

it('shows the loader while the user loads', () => {
    mockFlow = { isOnboardingComplete: false, isActivated: false, isPageLoading: true }
    render(<HomePage />)
    expect(screen.getByText('loading')).toBeInTheDocument()
    expect(screen.queryByText('attention-zone')).not.toBeInTheDocument()
})

it('hands identity verification to the balance section', () => {
    mockFlow = {
        isOnboardingComplete: false,
        isActivated: true,
        isIdentityVerified: true,
        isBalanceSettled: false,
    }
    render(<HomePage />)
    expect(mockBalanceSection).toHaveBeenCalledWith(
        expect.objectContaining({ isVerified: true, balance: 0n, isSettled: false, isStale: false })
    )
})

it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
])('reads Wrapped ahead with the gift (%p) and the live profile (%p): %p', (showWrapped, isUserLive, ready) => {
    mockFlow = { isOnboardingComplete: true, isActivated: true, isPageLoading: true, showWrapped, isUserLive }
    render(<HomePage />)
    expect(mockPreload).toHaveBeenLastCalledWith(ready)
})
