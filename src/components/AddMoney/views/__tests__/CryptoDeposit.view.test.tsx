/**
 * A deposit under the minimum can be lost: the screen says so beside the
 * minimum (TASK-25139).
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import type { CreateDepositAddressResponse, RhinoChainType } from '@/services/services.types'
import CryptoDepositView from '../CryptoDeposit.view'

jest.mock('../../hooks/useCryptoDepositPolling', () => ({
    useCryptoDepositPolling: () => ({ status: 'not_started', resetStatus: jest.fn(), isResetting: false }),
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('../../components/DepositAddressCard', () => ({ DepositAddressCard: () => null }))
jest.mock('../../components/HowToDepositDrawer', () => ({ __esModule: true, default: () => null }))
jest.mock('../../components/SupportedNetworksDrawer', () => ({ __esModule: true, default: () => null }))

const renderView = (minDepositLimitUsd: number, network: RhinoChainType = 'TRON', isError = false) =>
    render(
        <IntlWrapper>
            <CryptoDepositView
                network={network}
                isError={isError}
                depositAddressData={
                    {
                        depositAddress:
                            network === 'EVM' ? '0x0000000000000000000000000000000000000001' : 'TTestDepositAddress',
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

describe('CryptoDepositView USDC preparation', () => {
    it('shows the two routes once on the EVM page and keeps the deposit warnings visible', () => {
        renderView(5, 'EVM')

        fireEvent.click(screen.getByText(en.addMoney.crypto.unsupportedAssetHelp))
        for (const name of [en.addMoney.crypto.swapPolygonPol, en.addMoney.crypto.bridgeAvalancheUsdc]) {
            expect(screen.getByRole('link', { name })).toBeVisible()
        }
        expect(screen.getByText(en.addMoney.crypto.belowMinimumLoss)).toBeVisible()
        expect(screen.getByText(en.addMoney.crypto.warningDescription)).toBeVisible()
    })

    it.each(['SOL', 'TRON'] as const)('does not offer EVM routes for %s deposits', (network) => {
        renderView(0, network)
        expect(screen.queryByText(en.addMoney.crypto.unsupportedAssetHelp)).not.toBeInTheDocument()
    })

    it('hides the routes when an address refetch fails with cached data', () => {
        renderView(5, 'EVM', true)
        expect(screen.queryByText(en.addMoney.crypto.unsupportedAssetHelp)).not.toBeInTheDocument()
    })
})
