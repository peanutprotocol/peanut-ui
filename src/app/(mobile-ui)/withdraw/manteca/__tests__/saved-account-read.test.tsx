/**
 * /withdraw/manteca?account=<id>: the account comes from the live profile only. The profile saved
 * on the device holds no bank accounts, so the page waits, and a failed read is the profile error,
 * never the empty bank form of an account that is gone.
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import type { SavedAccountParam } from '@/features/withdraw/useSavedAccountParam'

let mockParam: SavedAccountParam = { status: 'loading' }
jest.mock('@/features/withdraw/useSavedAccountParam', () => ({ useSavedAccountParam: () => mockParam }))
jest.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams('method=bank-transfer&country=argentina&account=acct-1'),
}))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => <div data-testid="loading" /> }))
jest.mock('@/components/Global/BackendErrorScreen', () => ({
    __esModule: true,
    default: () => <div data-testid="profile-error" />,
}))
jest.mock('@/components/Global/RouteAlias', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    useKillSwitches: () => ({ disabledMantecaCurrencies: [] }),
}))
jest.mock('@/features/pix/usePixKeySend', () => ({ usePixKeySend: () => ({ via: null, block: null }) }))
jest.mock('@/hooks/useSendFlowOrigin', () => ({ useSendFlowOrigin: () => ({ isFromSendFlow: false }) }))
jest.mock('@/features/brazil-pause/components/BrazilPausedScreen', () => ({ BrazilPausedScreen: () => null }))
jest.mock('@/components/Global/Banner/MantecaTransfersMaintenanceView', () => ({
    MantecaTransfersMaintenanceView: () => null,
}))
jest.mock('@/features/withdraw/views/PixKeySendView', () => ({ __esModule: true, default: () => null }))
jest.mock('@/features/paperwork-verification/KycFeatureActivationGate', () => ({
    KycFeatureActivationGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
jest.mock('@/features/withdraw/views/MantecaBankWithdrawFlow', () => ({
    __esModule: true,
    default: () => <div data-testid="manteca-flow" />,
}))

import MantecaWithdrawFlow from '../page'

describe('/withdraw/manteca with a saved account in the URL', () => {
    it('shows the loader before the live profile', () => {
        mockParam = { status: 'loading' }
        render(<MantecaWithdrawFlow />)
        expect(screen.getByTestId('loading')).toBeInTheDocument()
        expect(screen.queryByTestId('manteca-flow')).not.toBeInTheDocument()
    })

    it('shows the profile error after a failed read, not the flow with an empty bank form', () => {
        mockParam = { status: 'failed' }
        render(<MantecaWithdrawFlow />)
        expect(screen.getByTestId('profile-error')).toBeInTheDocument()
        expect(screen.queryByTestId('manteca-flow')).not.toBeInTheDocument()
    })

    it('opens the flow once the live profile answered', () => {
        mockParam = { status: 'ready', account: null }
        render(<MantecaWithdrawFlow />)
        expect(screen.getByTestId('manteca-flow')).toBeInTheDocument()
    })
})
