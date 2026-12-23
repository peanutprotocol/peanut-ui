import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { USER } from '@/constants/query.consts'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import type { NextAction } from '@/types/capabilities'
import { AttentionFlowHost } from '../AttentionFlowHost'
import { useAttentionFlows } from '../AttentionFlowContext'

let lastTosProps: {
    visible: boolean
    actionKey?: string
    country?: string
    onAccepted?: () => void
    onComplete: () => void
    onSkip: () => void
} | null = null

jest.mock('@/components/Kyc/BridgeTosStep', () => ({
    BridgeTosStep: (props: NonNullable<typeof lastTosProps>) => {
        lastTosProps = props
        return props.visible ? <div data-testid="hosted-bridge-tos" /> : null
    },
}))
jest.mock('@/hooks/useDocumentRequestFlow', () => ({
    useDocumentRequestFlow: () => ({ modals: null, start: jest.fn(), isLoading: false, error: null }),
}))
jest.mock('@/features/payments/flows/qr-pay/useQrIdentityCheck', () => ({
    useQrIdentityCheck: () => ({ modals: null }),
}))

function Trigger({ task }: { task: NextAction }) {
    const flows = useAttentionFlows()
    return (
        <button type="button" onClick={() => flows?.setTosTask(task)}>
            open tos
        </button>
    )
}

describe('AttentionFlowHost', () => {
    beforeEach(() => {
        lastTosProps = null
    })

    it('passes actionKey, country, and invalidates USER + deposit accounts when BridgeTosStep accepts', () => {
        const queryClient = new QueryClient()
        const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries')
        const task: NextAction = { key: 'accept-tos:sepa', kind: 'accept-tos', purpose: 'accept-bridge-tos-sepa' }

        render(
            <QueryClientProvider client={queryClient}>
                <AttentionFlowHost>
                    <Trigger task={task} />
                </AttentionFlowHost>
            </QueryClientProvider>
        )

        fireEvent.click(screen.getByRole('button', { name: 'open tos' }))
        expect(screen.getByTestId('hosted-bridge-tos')).toBeInTheDocument()
        expect(lastTosProps?.actionKey).toBe('accept-tos:sepa')
        expect(lastTosProps?.country).toBe('EU')

        act(() => {
            lastTosProps?.onAccepted?.()
            lastTosProps?.onComplete()
        })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [USER] })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
        expect(screen.queryByTestId('hosted-bridge-tos')).toBeNull()
        queryClient.clear()
    })
})
