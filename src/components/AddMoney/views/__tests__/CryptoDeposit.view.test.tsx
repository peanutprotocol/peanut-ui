/**
 * A deposit under the minimum is never credited: the screen says so beside the
 * minimum (TASK-25139).
 */
import { render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import type { CreateDepositAddressResponse } from '@/services/services.types'
import CryptoDepositView from '../CryptoDeposit.view'

jest.mock('../../hooks/useCryptoDepositPolling', () => ({
    useCryptoDepositPolling: () => ({ status: 'not_started', resetStatus: jest.fn(), isResetting: false }),
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('../../components/DepositAddressCard', () => ({ DepositAddressCard: () => null }))
jest.mock('../../components/HowToDepositDrawer', () => ({ __esModule: true, default: () => null }))
jest.mock('../../components/SupportedNetworksDrawer', () => ({ __esModule: true, default: () => null }))

const renderView = (minDepositLimitUsd: number) =>
    render(
        <IntlWrapper>
            <CryptoDepositView
                network="TRON"
                depositAddressData={
                    {
                        depositAddress: 'TTestDepositAddress',
                        minDepositLimitUsd,
                        maxDepositLimitUsd: 5000,
                    } as CreateDepositAddressResponse
                }
                isLoading={false}
                onSuccess={jest.fn()}
                onBack={jest.fn()}
            />
        </IntlWrapper>
    )

describe('CryptoDepositView under-minimum warning', () => {
    it('warns where the minimum is shown', () => {
        renderView(5)

        expect(screen.getByText(en.addMoney.crypto.belowMinimumLoss)).toBeInTheDocument()
    })

    it('says nothing where there is no minimum', () => {
        renderView(0)

        expect(screen.queryByText(en.addMoney.crypto.belowMinimumLoss)).not.toBeInTheDocument()
    })
})
