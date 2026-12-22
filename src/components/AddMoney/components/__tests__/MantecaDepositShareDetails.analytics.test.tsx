import React from 'react'
import { fireEvent, screen } from '@testing-library/react'
import posthog from 'posthog-js'
import { renderWithIntl } from '@/test-utils/intl'
import MantecaDepositShareDetails from '../MantecaDepositShareDetails'
import type { MantecaDepositResponseData } from '@/types/manteca.types'

jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('next/navigation', () => ({
    useParams: () => ({ country: 'argentina' }),
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Profile/AvatarWithBadge', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/Provider/ProviderHelp', () => ({ ProviderHelp: () => null }))
jest.mock('@/components/0_Bruddle/Toast', () => ({
    useToast: () => ({ success: jest.fn(), error: jest.fn() }),
}))
jest.mock('@/utils/clipboard.utils', () => ({
    copyTextToClipboard: jest.fn().mockResolvedValue(true),
}))
jest.mock('@/components/Global/ShareButton/useShareAction', () => ({
    useShareAction: () => jest.fn().mockResolvedValue(undefined),
}))
// the real control runs onCopy once the text reached the clipboard
jest.mock('@/components/Global/CopyToClipboard', () => ({
    __esModule: true,
    default: ({ textToCopy, onCopy }: { textToCopy: string; onCopy?: () => void }) => (
        <button onClick={onCopy}>{`copy ${textToCopy}`}</button>
    ),
}))

const CVU = '0000003100000000000001'
const ALIAS = 'peanut.alias'

const order = {
    details: { depositAddress: CVU, depositAlias: ALIAS, price: '1000', withdrawCostInAsset: '0.001' },
    stages: {
        '1': { thresholdAmount: '10000', asset: 'ARS', expireAt: new Date(Date.now() + 30 * 60_000).toISOString() },
        '3': { amount: '10' },
    },
} as unknown as MantecaDepositResponseData

const captured = () => jest.mocked(posthog.capture).mock.calls
const base = { method_type: 'manteca', country: 'argentina' }

beforeEach(() => jest.mocked(posthog.capture).mockClear())

describe('what the user did with the peso transfer details', () => {
    it('reports a copied CVU or alias, a share and "I\'ve sent the transfer", without the account details', () => {
        const onSent = jest.fn()
        renderWithIntl(
            <MantecaDepositShareDetails
                depositDetails={order}
                arsStatus="pending"
                onBack={jest.fn()}
                onDone={jest.fn()}
                onSent={onSent}
            />
        )
        expect(captured()).toEqual([])

        fireEvent.click(screen.getByRole('button', { name: 'copy 10000,00' }))
        fireEvent.click(screen.getByRole('button', { name: `copy ${CVU}` }))
        fireEvent.click(screen.getByRole('button', { name: `copy ${ALIAS}` }))
        fireEvent.click(screen.getByRole('button', { name: 'Share details' }))
        fireEvent.click(screen.getByRole('button', { name: "I've sent the transfer" }))

        expect(captured()).toEqual([
            ['deposit_details_copied', { ...base, field: 'amount' }],
            ['deposit_details_copied', { ...base, field: 'cvu' }],
            ['deposit_details_copied', { ...base, field: 'alias' }],
            ['deposit_details_shared', base],
            ['deposit_transfer_sent_tapped', base],
        ])
        expect(onSent).toHaveBeenCalledTimes(1)
        // bank coordinates never reach analytics
        expect(JSON.stringify(captured())).not.toContain(CVU)
        expect(JSON.stringify(captured())).not.toContain(ALIAS)
    })

    it('reports the expired card once, and the tap on "Start a new deposit"', () => {
        const onStartOver = jest.fn()
        const props = { depositDetails: order, onBack: jest.fn(), onDone: jest.fn(), onStartOver }
        const { rerender } = renderWithIntl(<MantecaDepositShareDetails {...props} arsStatus="pending" />)
        expect(captured()).toEqual([])

        rerender(<MantecaDepositShareDetails {...props} arsStatus="expired" />)
        rerender(<MantecaDepositShareDetails {...props} arsStatus="expired" />)
        expect(captured()).toEqual([['deposit_order_expired_shown', base]])

        fireEvent.click(screen.getByRole('button', { name: 'Start a new deposit' }))
        expect(captured()[1]).toEqual(['deposit_restart_tapped', base])
        expect(onStartOver).toHaveBeenCalledTimes(1)
    })

    it('copies ARS amounts with a decimal comma and no thousands separator for Argentine bank apps', () => {
        const decimalOrder = {
            ...order,
            stages: {
                ...order.stages,
                '1': { ...order.stages['1'], thresholdAmount: '1777.34', asset: 'ARS' },
            },
        } as unknown as MantecaDepositResponseData
        renderWithIntl(
            <MantecaDepositShareDetails
                depositDetails={decimalOrder}
                arsStatus="pending"
                onBack={jest.fn()}
                onDone={jest.fn()}
            />
        )
        expect(screen.getByRole('button', { name: 'copy 1777,34' })).toBeInTheDocument()
    })

    it('a failed order is not reported as expired', () => {
        renderWithIntl(
            <MantecaDepositShareDetails
                depositDetails={order}
                arsStatus="failed"
                onBack={jest.fn()}
                onDone={jest.fn()}
            />
        )
        expect(captured()).toEqual([])
    })
})
